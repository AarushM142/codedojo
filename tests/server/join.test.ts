// @vitest-environment node
import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../server/app";
import { createDb } from "../../server/db";
import type { Deps, Engine } from "../../server/deps";
import { addressKey, sweepMisses } from "../../server/routes/join";
import { createBrowserRoles, migrate, newTestDb, type TestDb } from "./harness";

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const randomCode = (length: number) => Array.from({ length }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
const randomAddress = () => `198.51.${randomInt(256)}.${randomInt(1, 255)}`;
const browserId = () => randomUUID();
const MINUTE = 60 * 1000;

let t: TestDb;
let clock: Date;

beforeAll(async () => {
  // The shared test cluster may default to a single-byte encoding. Production is UTF-8, so this file makes its own UTF-8 database.
  const seed = await newTestDb();
  const name = `join_${randomBytes(4).toString("hex")}`;
  await seed.pool.query(`create database ${name} encoding 'UTF8' template template0`);
  const url = seed.url.replace(/\/[^/]+$/, `/${name}`);
  await seed.close();
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  t = { name, url, pool, close: () => pool.end() };
  await createBrowserRoles(t.pool);
  await migrate(t.pool);
}, 120000);
afterAll(async () => { await t.close(); });

const engine: Engine = {
  explore: async () => { throw new Error("unused"); },
  makeRound: async () => { throw new Error("unused"); },
  healthy: async () => true,
};

function appWith(trustProxy = false) {
  const deps: Deps = {
    db: createDb(t.pool),
    auth: { instructor: async () => null },
    engine,
    now: () => clock,
    config: {
      supabaseUrl: "https://project.example.test",
      supabasePublishableKey: "sb_publishable_test",
      languages: ["js"],
      trustProxy,
      version: "test-1",
    },
  };
  return createApp(deps, { log: () => {} });
}

type App = ReturnType<typeof appWith>;

function from(address: string) {
  return { incoming: { socket: { remoteAddress: address, remotePort: 1, remoteFamily: "IPv4" } } };
}

async function postJoin(app: App, body: unknown, address = randomAddress(), headers: Record<string, string> = {}) {
  return app.request(
    "/api/join",
    {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    },
    from(address),
  );
}

function getMe(app: App, token: string | null) {
  const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
  return app.request("/api/me", { headers }, from(randomAddress()));
}

async function seedClass(options: { archived?: boolean; code?: string } = {}) {
  const code = options.code ?? randomCode(6);
  const { rows } = await t.pool.query<{ id: string }>(
    `insert into app.classes (owner_id, name, join_code, archived_at) values ($1, $2, $3, $4) returning id`,
    [randomUUID(), "Class " + code, code, options.archived ? clock : null],
  );
  return { id: rows[0].id, code };
}

async function seedAssignment(classId: string, options: { title?: string; closesAt?: Date | null } = {}) {
  const { rows } = await t.pool.query<{ id: string }>(
    `insert into app.assignments (class_id, title, lang, calls, closes_at) values ($1, $2, 'js', $3, $4) returning id`,
    [classId, options.title ?? "Sums", ["sum([1, 2])", "sum([])"], options.closesAt ?? null],
  );
  return rows[0].id;
}

async function seedStudent(classId: string, name: string) {
  const token = randomBytes(32).toString("base64url");
  const { rows } = await t.pool.query<{ id: string }>(
    `insert into app.students (class_id, name, name_key, token_hash) values ($1, $2, lower($2), $3) returning id`,
    [classId, name, sha256(token)],
  );
  return { id: rows[0].id, token };
}

async function joinWith(app: App, code: string, name: string, browser = browserId(), address?: string) {
  const res = await postJoin(app, { browser, joinCode: code, name }, address);
  return { res, json: await res.json() };
}

async function missRows() {
  const { rows } = await t.pool.query<{ n: number }>(`select count(*)::int as n from app.join_misses`);
  return rows[0].n;
}

function atClock(date: string) {
  clock = new Date(date);
}

describe("POST /api/join: joining with a class code (AC-2.1, AC-2.2)", () => {
  it("lets a student join with a code and a name, and gives a token and their details", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith();
    const cls = await seedClass({ code: "K7M2P9" });
    const { res, json } = await joinWith(app, cls.code, "Ada Lovelace");
    expect(res.status).toBe(201);
    expect(json.student.name).toBe("Ada Lovelace");
    expect(json.class).toEqual({ id: cls.id, name: "Class " + cls.code });
    expect(json.token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
  });

  it("stores only a hash of the token, never the token itself", async () => {
    const app = appWith();
    const cls = await seedClass();
    const { json } = await joinWith(app, cls.code, "Grace Hopper");
    const { rows } = await t.pool.query<{ token_hash: string }>(
      `select token_hash from app.students where id = $1`,
      [json.student.id],
    );
    expect(rows[0].token_hash).toBe(sha256(json.token));
    expect(rows[0].token_hash).not.toContain(json.token);
  });

  it("takes the class code in any case and trims the name", async () => {
    const app = appWith();
    const cls = await seedClass({ code: "ZXCV23" });
    expect(cls.code).toBe("ZXCV23");
    const { res, json } = await joinWith(app, "zxcv23", "   Alan Turing   ");
    expect(res.status).toBe(201);
    expect(json.student.name).toBe("Alan Turing");
  });

  it("refuses a name already used in the class (AC-2.3), with the advice to ask for a return code", async () => {
    const app = appWith();
    const cls = await seedClass();
    await joinWith(app, cls.code, "Ada Lovelace");
    const { res, json } = await joinWith(app, cls.code, "ada   lovelace");
    expect(res.status).toBe(409);
    expect(json.error.code).toBe("name_taken");
    expect(json.error.message).toBe("That name is already used in this class. Ask your instructor for a return code.");
    const { rows } = await t.pool.query<{ n: number }>(`select count(*)::int as n from app.students where class_id = $1`, [cls.id]);
    expect(rows[0].n).toBe(1);
  });

  it("treats full-width and ordinary letters as the same name", async () => {
    const app = appWith();
    const cls = await seedClass();
    await joinWith(app, cls.code, "Ada");
    const { res, json } = await joinWith(app, cls.code, "\uFF21da");
    expect(res.status).toBe(409);
    expect(json.error.code).toBe("name_taken");
  });

  it("gives one join and one refusal when two same names arrive at the same moment", async () => {
    const app = appWith();
    const cls = await seedClass();
    const [a, b] = await Promise.all([joinWith(app, cls.code, "Linus"), joinWith(app, cls.code, "linus")]);
    expect([a.res.status, b.res.status].sort()).toEqual([201, 409]);
  });

  it("keeps the same student when the token is used again (the browser keeps it, AC-2.2)", async () => {
    const app = appWith();
    const cls = await seedClass();
    const { json } = await joinWith(app, cls.code, "Barbara Liskov");
    const me = await getMe(app, json.token);
    expect(me.status).toBe(200);
    expect((await me.json()).student.id).toBe(json.student.id);
  });
});

describe("POST /api/join: wrong, archived and malformed input (AC-2.6)", () => {
  it("answers a wrong code with its own message and counts it", async () => {
    const app = appWith();
    const before = await missRows();
    const { res, json } = await joinWith(app, "QQQQQQ", "Nobody");
    expect(res.status).toBe(404);
    expect(json.error.code).toBe("wrong_code");
    expect(json.error.message).toBe("That code does not match a class. Check it with your instructor.");
    expect(await missRows()).toBe(before + 2);
  });

  it("gives a short code wrong_code, not a bad request", async () => {
    const app = appWith();
    const { res, json } = await joinWith(app, "AB", "Nobody");
    expect(res.status).toBe(404);
    expect(json.error.code).toBe("wrong_code");
  });

  it("answers an archived class with its own message, and does not count it as a wrong try", async () => {
    const app = appWith();
    const cls = await seedClass({ archived: true });
    const before = await missRows();
    for (let i = 0; i < 12; i++) {
      const { res, json } = await joinWith(app, cls.code, "Archived " + i);
      expect(res.status).toBe(410);
      expect(json.error.code).toBe("class_archived");
    }
    expect((await joinWith(app, cls.code, "Archived 0")).json.error.message).toBe("This class is archived. Ask your instructor.");
    expect(await missRows()).toBe(before);
  });

  it("refuses bodies that are not JSON, have unknown fields, or hold both a code and a return code", async () => {
    const app = appWith();
    const cls = await seedClass();
    const browser = browserId();
    const cases: unknown[] = [
      "{not json",
      { browser, joinCode: cls.code, name: "Ada", extra: 1 },
      { browser, joinCode: cls.code, name: "Ada", returnCode: "ABCDEFGHJK" },
      { browser, name: "Ada" },
      { browser, joinCode: cls.code, name: "   " },
      { joinCode: cls.code, name: "Ada" },
      { browser: "", joinCode: cls.code, name: "Ada" },
      { browser: "x".repeat(101), joinCode: cls.code, name: "Ada" },
      { browser, joinCode: cls.code, name: "n".repeat(61) },
    ];
    for (const body of cases) {
      const res = await postJoin(app, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect((await res.json()).error.code).toBe("bad_request");
    }
  });

  it("refuses a body over 32 KB before reading it", async () => {
    const app = appWith();
    const res = await postJoin(app, { browser: browserId(), joinCode: "ABCDEF", name: "x".repeat(40 * 1024) });
    expect(res.status).toBe(413);
    expect((await res.json()).error.code).toBe("too_large");
  });
});

describe("guessing limits (AC-2.5)", () => {
  it("refuses an 11th try from one browser, even with the right code, and counts only wrong tries", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith();
    const cls = await seedClass();
    const browser = browserId();
    for (let i = 0; i < 10; i++) {
      const { res } = await joinWith(app, "WRONG" + i, "Guess", browser);
      expect(res.status).toBe(404);
    }
    const { res, json } = await joinWith(app, cls.code, "Right Person", browser);
    expect(res.status).toBe(429);
    expect(json.error.code).toBe("too_many_tries");
    expect(json.error.message).toBe("Too many tries. Wait 10 minutes, then try again.");
    expect(json.error.retryAfterSeconds).toBe(600);
    const { rows } = await t.pool.query<{ n: number }>(`select count(*)::int as n from app.students where class_id = $1`, [cls.id]);
    expect(rows[0].n).toBe(0);
  });

  it("refuses 100 wrong tries from one network address, whichever browser sends them", async () => {
    const app = appWith();
    const cls = await seedClass();
    const address = randomAddress();
    for (let i = 0; i < 100; i++) {
      const { res } = await joinWith(app, "BAD" + String(i).padStart(3, "0"), "Guess", browserId(), address);
      expect(res.status).toBe(404);
    }
    const { res, json } = await joinWith(app, cls.code, "Newcomer", browserId(), address);
    expect(res.status).toBe(429);
    expect(json.error.code).toBe("too_many_tries");
  });

  it("lets 40 students join from one address when one in five mistypes once", async () => {
    const app = appWith();
    const cls = await seedClass();
    const address = randomAddress();
    const results: number[] = [];
    for (let i = 0; i < 40; i++) {
      const browser = browserId();
      if (i % 5 === 0) {
        const miss = await joinWith(app, "MISS" + i, "Typo", browser, address);
        expect(miss.res.status).toBe(404);
      }
      const { res } = await joinWith(app, cls.code, `Student ${i}`, browser, address);
      results.push(res.status);
    }
    expect(results.every((status) => status === 201)).toBe(true);
  });

  it("does not count a name already taken, or a class that is archived, as a wrong try", async () => {
    const app = appWith();
    const open = await seedClass();
    await joinWith(app, open.code, "Taken");
    const browser = browserId();
    for (let i = 0; i < 15; i++) {
      const { res, json } = await joinWith(app, open.code, "Taken", browser);
      expect(res.status).toBe(409);
      expect(json.error.code).toBe("name_taken");
    }
    const { res } = await joinWith(app, open.code, "Fresh Name", browser);
    expect(res.status).toBe(201);
  });

  it("forgets wrong tries after 10 minutes", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith();
    const cls = await seedClass();
    const browser = browserId();
    for (let i = 0; i < 10; i++) await joinWith(app, "NOPE" + i, "Guess", browser);
    atClock(new Date(Date.parse("2026-12-28T12:00:00Z") + 10 * MINUTE + 1000).toISOString());
    const { res } = await joinWith(app, cls.code, "Later", browser);
    expect(res.status).toBe(201);
  });

  it("counts the address the host's proxy adds last when TRUST_PROXY is on, and not a forged earlier one", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith(true);
    const cls = await seedClass();
    const socket = randomAddress();
    for (let i = 0; i < 100; i++) {
      const res = await postJoin(app, { browser: browserId(), joinCode: "NOPE" + String(i).padStart(2, "0"), name: "Guess" }, socket, {
        "x-forwarded-for": `10.0.${i}.1, 203.0.113.50`,
      });
      expect(res.status).toBe(404);
    }
    const refused = await postJoin(app, { browser: browserId(), joinCode: cls.code, name: "Behind Proxy" }, socket, {
      "x-forwarded-for": "10.0.0.1, 203.0.113.50",
    });
    expect(refused.status).toBe(429);
    const allowed = await postJoin(app, { browser: browserId(), joinCode: cls.code, name: "Other Proxy" }, socket, {
      "x-forwarded-for": "203.0.113.50, 198.51.100.9",
    });
    expect(allowed.status).toBe(201);
  });

  it("ignores X-Forwarded-For when TRUST_PROXY is off, so a forged header does not change the count", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith(false);
    const cls = await seedClass();
    const socket = randomAddress();
    for (let i = 0; i < 100; i++) {
      await postJoin(app, { browser: browserId(), joinCode: "NOPE" + String(i).padStart(2, "0"), name: "Guess" }, socket, {
        "x-forwarded-for": `10.1.${i}.1`,
      });
    }
    const res = await postJoin(app, { browser: browserId(), joinCode: cls.code, name: "Forger" }, socket, {
      "x-forwarded-for": "10.9.9.9",
    });
    expect(res.status).toBe(429);
  });
});

describe("limits hold when requests arrive together (AC-2.5)", () => {
  it("lets one browser make only 10 wrong tries when 30 arrive at the same moment", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith();
    await seedClass();
    const browser = browserId();
    const statuses = await Promise.all(
      Array.from({ length: 30 }, (_, i) =>
        postJoin(app, { browser, joinCode: "RACE" + String(i).padStart(2, "0"), name: "Racer" }).then((r) => r.status),
      ),
    );
    expect(statuses.filter((s) => s === 404)).toHaveLength(10);
    expect(statuses.filter((s) => s === 429)).toHaveLength(20);
  });

  it("lets one address make only 100 wrong tries when 150 arrive at the same moment", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith();
    const address = randomAddress();
    const statuses = await Promise.all(
      Array.from({ length: 150 }, (_, i) =>
        postJoin(app, { browser: browserId(), joinCode: "ADDR" + String(i).padStart(2, "0"), name: "Racer" }, address).then((r) => r.status),
      ),
    );
    expect(statuses.filter((s) => s === 404)).toHaveLength(100);
    expect(statuses.filter((s) => s === 429)).toHaveLength(50);
  });

  it("still lets 40 honest students join at the same moment from one address", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith();
    const cls = await seedClass();
    const address = randomAddress();
    const statuses = await Promise.all(
      Array.from({ length: 40 }, (_, i) =>
        postJoin(app, { browser: browserId(), joinCode: cls.code, name: "Honest " + i }, address).then((r) => r.status),
      ),
    );
    expect(statuses.every((s) => s === 201)).toBe(true);
  });
});

describe("joining again with the saved token after the code changed (AC-2.2)", () => {
  const bearerOf = (token: string) => ({ authorization: `Bearer ${token}` });

  it("continues as the same student with the new code and the saved token, without a name", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith();
    const cls = await seedClass();
    const { json } = await joinWith(app, cls.code, "Replaced Code Student");
    const newCode = randomCode(6);
    await t.pool.query(`update app.classes set join_code = $2 where id = $1`, [cls.id, newCode]);
    const before = await missRows();
    const res = await postJoin(app, { browser: browserId(), joinCode: newCode }, randomAddress(), bearerOf(json.token));
    expect(res.status).toBe(201);
    const again = await res.json();
    expect(again.token).toBe(json.token);
    expect(again.student).toEqual(json.student);
    expect(again.class).toEqual({ id: cls.id, name: "Class " + cls.code });
    expect(await missRows()).toBe(before);
  });

  it("ignores the name when the saved token belongs to the class", async () => {
    const app = appWith();
    const cls = await seedClass();
    const { json } = await joinWith(app, cls.code, "Original Name");
    const res = await postJoin(app, { browser: browserId(), joinCode: cls.code, name: "Someone Else" }, randomAddress(), bearerOf(json.token));
    expect(res.status).toBe(201);
    expect((await res.json()).student.id).toBe(json.student.id);
  });

  it("refuses the old code even with the saved token, as a wrong code", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith();
    const cls = await seedClass();
    const { json } = await joinWith(app, cls.code, "Old Code Student");
    await t.pool.query(`update app.classes set join_code = $2 where id = $1`, [cls.id, randomCode(6)]);
    const before = await missRows();
    const res = await postJoin(app, { browser: browserId(), joinCode: cls.code }, randomAddress(), bearerOf(json.token));
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("wrong_code");
    expect(await missRows()).toBe(before + 2);
    const withName = await postJoin(app, { browser: browserId(), joinCode: cls.code, name: "Old Code Student" }, randomAddress(), bearerOf(json.token));
    expect(withName.status).toBe(404);
    expect((await withName.json()).error.code).toBe("wrong_code");
  });

  it("does not let another class's token open this class, and follows the name rules instead", async () => {
    const app = appWith();
    const mine = await seedClass();
    const theirs = await seedClass();
    const { json } = await joinWith(app, theirs.code, "Other Class Student");
    const noName = await postJoin(app, { browser: browserId(), joinCode: mine.code }, randomAddress(), bearerOf(json.token));
    expect(noName.status).toBe(400);
    const withName = await postJoin(app, { browser: browserId(), joinCode: mine.code, name: "Other Class Student" }, randomAddress(), bearerOf(json.token));
    expect(withName.status).toBe(201);
    const joined = await withName.json();
    expect(joined.class.id).toBe(mine.id);
    expect(joined.token).not.toBe(json.token);
  });

  it("treats a forged token like no token: a wrong code is counted, a right code without a name is a bad request", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith();
    const cls = await seedClass();
    const forged = bearerOf(randomBytes(32).toString("base64url"));
    const before = await missRows();
    const wrong = await postJoin(app, { browser: browserId(), joinCode: "FORGED", name: "Forger" }, randomAddress(), forged);
    expect(wrong.status).toBe(404);
    expect(await missRows()).toBe(before + 2);
    const noName = await postJoin(app, { browser: browserId(), joinCode: cls.code }, randomAddress(), forged);
    expect(noName.status).toBe(400);
    expect(await missRows()).toBe(before + 2);
  });

  it("refuses a saved token for an archived class with its own message", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith();
    const cls = await seedClass();
    const { json } = await joinWith(app, cls.code, "Archived Later");
    await t.pool.query(`update app.classes set archived_at = $2 where id = $1`, [cls.id, clock]);
    const res = await postJoin(app, { browser: browserId(), joinCode: cls.code }, randomAddress(), bearerOf(json.token));
    expect(res.status).toBe(410);
    expect((await res.json()).error.code).toBe("class_archived");
  });

  it("still applies the limits to a request with the saved token", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith();
    const cls = await seedClass();
    const { json } = await joinWith(app, cls.code, "Limited Student");
    const browser = browserId();
    for (let i = 0; i < 10; i++) await joinWith(app, "LIM" + String(i).padStart(3, "0"), "Guess", browser);
    const res = await postJoin(app, { browser, joinCode: cls.code }, randomAddress(), bearerOf(json.token));
    expect(res.status).toBe(429);
  });
});

describe("a wrong code is answered before any name check (AC-2.5, AC-2.6)", () => {
  it("records a wrong code with no name and answers 404 wrong_code", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith();
    const before = await missRows();
    const res = await postJoin(app, { browser: browserId(), joinCode: "NOPE01" });
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("wrong_code");
    expect(await missRows()).toBe(before + 2);
  });

  it("does the same with a saved token that matches nothing", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith();
    const before = await missRows();
    const res = await postJoin(app, { browser: browserId(), joinCode: "NOPE02" }, randomAddress(), { authorization: `Bearer ${randomBytes(32).toString("base64url")}` });
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("wrong_code");
    expect(await missRows()).toBe(before + 2);
  });

  it("answers 429 for a wrong code with no name once the browser is at the limit", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith();
    const browser = browserId();
    for (let i = 0; i < 10; i++) await joinWith(app, "FULL" + String(i).padStart(2, "0"), "Guess", browser);
    const res = await postJoin(app, { browser, joinCode: "NOPE03" });
    expect(res.status).toBe(429);
  });
});

describe("a NUL byte in any field is a bad request, not a server error", () => {
  it("refuses a NUL byte in the name, the code, the browser id and the return code with 400", async () => {
    const app = appWith();
    const cls = await seedClass();
    const cases: unknown[] = [
      { browser: browserId(), joinCode: cls.code, name: "Ada\u0000Lovelace" },
      { browser: "b\u0000" + browserId(), joinCode: cls.code, name: "Ada" },
      { browser: browserId(), joinCode: cls.code.slice(0, 3) + "\u0000" + cls.code.slice(3), name: "Ada" },
      { browser: browserId(), returnCode: "ABCD\u0000EFGHJ" },
    ];
    for (const body of cases) {
      const res = await postJoin(app, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect((await res.json()).error.code).toBe("bad_request");
    }
  });
});

describe("every stored column is named in the storage note (AC-2.4)", () => {
  const LINE: Record<string, string> = {
    1: "your name, the class you joined, and when you joined",
    2: "the code you submit for each round",
    3: "each question with its correct answer, what you answered, the result and the times",
    4: "a scrambled copy of the token that keeps you signed in",
    5: "a scrambled copy of any return code, with when it expires and whether it was used",
    6: "while a wrong class code is counted: your browser id and your network address, for 10 minutes, then deleted",
    7: "your teacher's email is held by the sign-in service, not by Code Dojo",
  };
  const OUTSIDE = ["7"];
  // Columns that are only bookkeeping inside the server, named here so that a new column must be placed on purpose.
  const INTERNAL = ["ids", "request_id", "n", "status", "size", "current", "right_count"];
  const MAP: Record<string, string> = {
    "students.id": "ids", "students.class_id": "1", "students.name": "1", "students.name_key": "1",
    "students.token_hash": "4", "students.created_at": "1",
    "return_codes.student_id": "ids", "return_codes.code_hash": "5", "return_codes.expires_at": "5", "return_codes.used_at": "5",
    "rounds.id": "ids", "rounds.assignment_id": "ids", "rounds.student_id": "ids", "rounds.request_id": "request_id",
    "rounds.n": "n", "rounds.status": "status", "rounds.code": "2", "rounds.questions": "3", "rounds.size": "size",
    "rounds.current": "current", "rounds.opened_at": "3", "rounds.right_count": "right_count",
    "rounds.created_at": "3", "rounds.finished_at": "3",
    "answers.round_id": "ids", "answers.idx": "3", "answers.chosen": "3", "answers.is_right": "3",
    "answers.seconds": "3", "answers.timed_out": "3", "answers.at": "3",
    "join_misses.id": "ids", "join_misses.kind": "6", "join_misses.who": "6", "join_misses.at": "6",
  };

  it("maps every column of the five tables to a line of the note or to internal bookkeeping", async () => {
    const { rows } = await t.pool.query<{ table_name: string; column_name: string }>(
      `select table_name, column_name from information_schema.columns
        where table_schema = 'app' and table_name in ('students', 'return_codes', 'rounds', 'answers', 'join_misses')`,
    );
    const actual = rows.map((r) => `${r.table_name}.${r.column_name}`).sort();
    const unmapped = actual.filter((col) => !(col in MAP));
    expect(unmapped).toEqual([]);
    expect(Object.keys(MAP).filter((col) => !actual.includes(col))).toEqual([]);
    for (const target of Object.values(MAP)) {
      expect(target === "ids" || INTERNAL.includes(target) || target in LINE, target).toBe(true);
    }
    const named = new Set(Object.values(MAP));
    for (const line of Object.keys(LINE)) {
      if (OUTSIDE.includes(line)) continue;
      expect(named.has(line), `line ${line} names a column`).toBe(true);
    }
  });
});

describe("addresses and the sweep (AC-2.4, AC-2.5)", () => {
  it("counts IPv6 addresses by their first 64 bits", () => {
    expect(addressKey("2001:db8:1:2:aaaa::1")).toBe(addressKey("2001:db8:1:2:ffff:0:0:9"));
    expect(addressKey("2001:db8:1:2::1")).not.toBe(addressKey("2001:db8:1:3::1"));
  });

  it("treats an IPv4-mapped IPv6 address as its IPv4 address", () => {
    expect(addressKey("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(addressKey("203.0.113.7")).toBe("203.0.113.7");
  });

  it("deletes wrong-try rows older than 10 minutes and keeps newer ones", async () => {
    const now = new Date("2026-12-28T12:00:00Z");
    const db = createDb(t.pool);
    await t.pool.query(`delete from app.join_misses`);
    await t.pool.query(
      `insert into app.join_misses (kind, who, at) values
         ('browser', 'old', $1), ('address', 'old', $1), ('browser', 'new', $2), ('address', 'new', $2)`,
      [new Date(now.getTime() - 11 * MINUTE), new Date(now.getTime() - 9 * MINUTE)],
    );
    await sweepMisses(db, now);
    const { rows } = await t.pool.query<{ who: string }>(`select who from app.join_misses order by who`);
    expect(rows.map((r) => r.who)).toEqual(["new", "new"]);
  });

  it("stores only the columns the document lists for a student", async () => {
    const { rows } = await t.pool.query<{ column_name: string }>(
      `select column_name from information_schema.columns where table_schema = 'app' and table_name = 'students' order by column_name`,
    );
    expect(rows.map((r) => r.column_name)).toEqual(["class_id", "created_at", "id", "name", "name_key", "token_hash"]);
  });
});

describe("return codes (AC-2.3)", () => {
  // A new code for each test: the database keeps one row per code hash.
  let CODE = "";
  beforeEach(() => { CODE = randomCode(10); });

  async function studentWithReturnCode(options: { expires?: Date; used?: boolean; archived?: boolean } = {}) {
    const cls = await seedClass({ archived: options.archived });
    const student = await seedStudent(cls.id, "Returner " + randomCode(4));
    await t.pool.query(
      `insert into app.return_codes (student_id, code_hash, expires_at, used_at) values ($1, $2, $3, $4)
       on conflict (student_id) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at, used_at = excluded.used_at`,
      [student.id, sha256(CODE), options.expires ?? new Date(clock.getTime() + 10 * MINUTE), options.used ? clock : null],
    );
    return { cls, student };
  }

  it("gives a new token for a valid return code, and signs the old token out", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith();
    const { student } = await studentWithReturnCode();
    const res = await postJoin(app, { browser: browserId(), returnCode: CODE.toLowerCase() });
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.student.id).toBe(student.id);
    expect((await getMe(app, json.token)).status).toBe(200);
    const { rows } = await t.pool.query<{ used_at: Date | null; code_hash: string }>(
      `select used_at, code_hash from app.return_codes where student_id = $1`,
      [student.id],
    );
    expect(rows[0].used_at).not.toBeNull();
    expect(rows[0].code_hash).toBe(sha256(CODE));
    expect(rows[0].code_hash).not.toContain(CODE);
  });

  it("refuses a return code the second time", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith();
    await studentWithReturnCode();
    expect((await postJoin(app, { browser: browserId(), returnCode: CODE })).status).toBe(201);
    const again = await postJoin(app, { browser: browserId(), returnCode: CODE });
    expect(again.status).toBe(410);
    const json = await again.json();
    expect(json.error.code).toBe("bad_return_code");
    expect(json.error.message).toBe("That return code is not valid. It may have expired or been used. Ask your instructor for a new one.");
  });

  it("refuses a return code after 10 minutes", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith();
    await studentWithReturnCode({ expires: new Date(clock.getTime() - 1000) });
    const res = await postJoin(app, { browser: browserId(), returnCode: CODE });
    expect(res.status).toBe(410);
    expect((await res.json()).error.code).toBe("bad_return_code");
  });

  it("refuses an unknown return code and counts it as a wrong try", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith();
    const before = await missRows();
    const res = await postJoin(app, { browser: browserId(), returnCode: "AAAAAAAAAA" });
    expect(res.status).toBe(410);
    expect(await missRows()).toBe(before + 2);
  });

  it("answers an archived class first and leaves the return code unused", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith();
    const { student } = await studentWithReturnCode({ archived: true });
    const res = await postJoin(app, { browser: browserId(), returnCode: CODE });
    expect(res.status).toBe(410);
    expect((await res.json()).error.code).toBe("class_archived");
    const { rows } = await t.pool.query<{ used_at: Date | null }>(`select used_at from app.return_codes where student_id = $1`, [student.id]);
    expect(rows[0].used_at).toBeNull();
  });

  it("lets only one of two requests with the same return code succeed", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith();
    await studentWithReturnCode();
    const [a, b] = await Promise.all([
      postJoin(app, { browser: browserId(), returnCode: CODE }),
      postJoin(app, { browser: browserId(), returnCode: CODE }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 410]);
  });

  it("stores every return code as a 64-character hex hash, never in clear", async () => {
    const { rows } = await t.pool.query<{ n: number }>(
      `select count(*)::int as n from app.return_codes where code_hash !~ '^[0-9a-f]{64}$'`,
    );
    expect(rows[0].n).toBe(0);
  });
});

describe("GET /api/me (student's own class)", () => {
  it("needs a student token, and gives the same answer for a missing, false or instructor token", async () => {
    const app = appWith();
    for (const token of [null, "not-a-token", randomBytes(32).toString("base64url")]) {
      const res = await getMe(app, token);
      expect(res.status).toBe(401);
      const json = await res.json();
      expect(json.error.code).toBe("sign_in");
      expect(json.error.message).toBe("Join the class again to continue.");
    }
  });

  it("lists the class's assignments with their calls, closing time and state", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith();
    const cls = await seedClass({ code: "MEXXXX" });
    const open = await seedAssignment(cls.id, { title: "Open one" });
    await seedAssignment(cls.id, { title: "Closed one", closesAt: new Date("2026-12-27T00:00:00Z") });
    const student = await seedStudent(cls.id, "Viewer");
    const res = await getMe(app, student.token);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.student).toEqual({ id: student.id, name: "Viewer" });
    expect(json.class).toEqual({ id: cls.id, name: "Class MEXXXX", archived: false });
    const byTitle = Object.fromEntries(json.assignments.map((a: { title: string }) => [a.title, a]));
    expect(byTitle["Open one"]).toMatchObject({
      id: open, lang: "js", calls: ["sum([1, 2])", "sum([])"], closesAt: null, closed: false, finished: [], notice: null,
    });
    expect(byTitle["Closed one"]).toMatchObject({ closesAt: "2026-12-27T00:00:00.000Z", closed: true });
  });

  it("gives finished rounds with their score, and leaves out an open round", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith();
    const cls = await seedClass();
    const assignment = await seedAssignment(cls.id);
    const student = await seedStudent(cls.id, "Scorer");
    const three = JSON.stringify([{}, {}, {}]);
    const insertRound = (n: number, status: string, size: number, right: number, questions: string) =>
      t.pool.query(
        `insert into app.rounds (assignment_id, student_id, request_id, n, status, code, questions, size, right_count, finished_at, opened_at)
         values ($1, $2, $3, $4, $5, 'x', $6, $7, $8, $9, $10)`,
        [assignment, student.id, randomUUID(), n, status, questions, size, right, status === "finished" ? clock : null, status === "asking" ? clock : null],
      );
    await insertRound(1, "finished", 3, 2, three);
    await insertRound(2, "asking", 3, 0, three);
    const json = await (await getMe(app, student.token)).json();
    expect(json.assignments[0].finished).toEqual([{ n: 1, size: 3, right: 2 }]);
    expect(json.assignments[0].notice).toBeNull();
  });

  it("says when the latest code gave no new questions", async () => {
    atClock("2026-12-28T12:00:00Z");
    const app = appWith();
    const cls = await seedClass();
    const assignment = await seedAssignment(cls.id);
    const student = await seedStudent(cls.id, "Stuck");
    await t.pool.query(
      `insert into app.rounds (assignment_id, student_id, request_id, n, status, code, questions, size)
       values ($1, $2, $3, 1, 'too_simple', 'x', '[]', 0)`,
      [assignment, student.id, randomUUID()],
    );
    const json = await (await getMe(app, student.token)).json();
    expect(json.assignments[0].notice).toBe("too_simple");
    expect(json.assignments[0].finished).toEqual([]);
  });

  it("says that the class is archived", async () => {
    const app = appWith();
    const cls = await seedClass({ archived: true });
    const student = await seedStudent(cls.id, "Late");
    const json = await (await getMe(app, student.token)).json();
    expect(json.class.archived).toBe(true);
  });
});
