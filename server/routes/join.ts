import { createHash, randomBytes } from "node:crypto";
import { isIPv6 } from "node:net";
import { getConnInfo } from "@hono/node-server/conninfo";
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";
import type { Joined, Me, RoundScore, StudentAssignment } from "../../src/class/api";
import type { Db, Deps, Vars } from "../deps";
import { body, fail, requireStudent } from "../http";
import { consoleLine } from "../log";

/** Wrong tries count for 10 minutes. */
const WINDOW_MS = 10 * 60 * 1000;
const BROWSER_LIMIT = 10;
const ADDRESS_LIMIT = 100;
const RETRY_SECONDS = 600;

// Postgres refuses a NUL byte in text, so it is a bad request here rather than a server error.
const noNul = (text: string) => !text.includes("\u0000");

const joinBody = z.object({
  browser: z.string().min(1).max(100).refine(noNul),
  joinCode: z.string().max(100).refine(noNul).optional(),
  name: z.string().trim().min(1).max(60).refine(noNul).optional(),
  returnCode: z.string().max(100).refine(noNul).optional(),
});

/** Tokens and return codes are kept only as SHA-256 hashes, in hex. */
const hashSecret = (text: string) => createHash("sha256").update(text).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");

/** The address that counts: IPv4 as it is, IPv6 by its first 64 bits, and IPv4-mapped IPv6 as IPv4. */
export function addressKey(raw: string): string {
  const text = raw.trim().toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (mapped) return mapped[1];
  if (!isIPv6(text)) return text.slice(0, 100);
  let normal: string;
  try {
    normal = new URL(`http://[${text}]/`).hostname.slice(1, -1);
  } catch {
    return text.slice(0, 100);
  }
  const [headText, tailText] = normal.split("::");
  const head = headText ? headText.split(":") : [];
  const tail = tailText ? tailText.split(":") : [];
  const fill = tailText === undefined ? [] : Array<string>(8 - head.length - tail.length).fill("0");
  return [...head, ...fill, ...tail].slice(0, 4).map((group) => group.padStart(4, "0")).join(":");
}

/** The address that counts: the last entry of X-Forwarded-For when the host's proxy is trusted, otherwise the socket's. */
function addressOf(c: Context, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = (c.req.header("x-forwarded-for") ?? "").split(",").map((part) => part.trim()).filter(Boolean);
    const last = forwarded[forwarded.length - 1];
    if (last) return addressKey(last);
  }
  try {
    return addressKey(getConnInfo(c).remote.address ?? "unknown");
  } catch {
    return "unknown";
  }
}

/** Deletes wrong tries older than 10 minutes. Every join calls it, and a timer calls it once a minute. */
export async function sweepMisses(db: Db, now: Date): Promise<void> {
  await db.query(`delete from app.join_misses where at <= $1`, [new Date(now.getTime() - WINDOW_MS)]);
}

/** The one-name-per-class key: NFKC, single spaces, lower case. */
function nameKey(name: string): string {
  return name.normalize("NFKC").replace(/\s+/g, " ").toLowerCase();
}

/** A wrong code or return code. Returned so that its wrong try is committed, then reported. */
interface Refused { code: "wrong_code" | "bad_return_code"; message: string }
const refused = (code: Refused["code"], message: string): Refused => ({ code, message });
const isRefused = (value: Joined | Refused): value is Refused => "code" in value;

const BAD_FIELD = "The request has a field that is missing, the wrong type or not allowed.";

/** The student's token sent with a join, if any. A token that is not a student's is simply not matched. */
function savedToken(c: Context): string | null {
  const match = /^Bearer (.+)$/.exec(c.req.header("authorization") ?? "");
  return match ? match[1].trim() : null;
}

const RETURN_CODE_REFUSED = "That return code is not valid. It may have expired or been used. Ask your instructor for a new one.";

/** The join and `me` routes. Nothing here stores a token or a return code in clear. */
export function joinRoutes(deps: Deps) {
  const app = new Hono<{ Variables: Partial<Vars> }>();
  const read = body(joinBody);

  // Once a minute. A failed sweep is logged with a fixed line, because the error text can hold connection details.
  const timer = setInterval(() => {
    sweepMisses(deps.db, deps.now()).catch(() => consoleLine("Could not clear old join counters."));
  }, 60 * 1000);
  timer.unref();

  app.post("/join", async (c) => {
    const input = await read(c);
    const saved = savedToken(c);
    // The name is checked after the code, so a wrong code is always recorded and answered first.
    const codeShape = input.joinCode !== undefined && input.returnCode === undefined;
    const returnShape = input.returnCode !== undefined && input.joinCode === undefined && input.name === undefined;
    if (!codeShape && !returnShape) {
      fail("bad_request", BAD_FIELD);
    }

    const at = deps.now();
    const address = addressOf(c, deps.config.trustProxy);
    // One transaction: the count, the wrong try and the join are decided together. The two locks are always taken
    // in the same order (browser, then address), so two requests cannot wait on each other.
    const outcome = await deps.db.tx(async (db): Promise<Joined | Refused> => {
      await db.query(`select pg_advisory_xact_lock(hashtextextended($1, 0))`, [`join:browser:${input.browser}`]);
      await db.query(`select pg_advisory_xact_lock(hashtextextended($1, 0))`, [`join:address:${address}`]);
      await db.query(`delete from app.join_misses where at <= $1`, [new Date(at.getTime() - WINDOW_MS)]);
      // Checked before the code is looked at, so a browser that is already over the limit learns nothing about the code.
      const [counts] = await db.query<{ browser: number; address: number }>(
        `select count(*) filter (where kind = 'browser' and who = $1)::int as browser,
                count(*) filter (where kind = 'address' and who = $2)::int as address
           from app.join_misses where at > $3`,
        [input.browser, address, new Date(at.getTime() - WINDOW_MS)],
      );
      if (counts.browser >= BROWSER_LIMIT || counts.address >= ADDRESS_LIMIT) {
        fail("too_many_tries", "Too many tries. Wait 10 minutes, then try again.", RETRY_SECONDS);
      }

      // A refused code is returned, not thrown, so the transaction commits the wrong try.
      const recordMiss = () => db.query(
        `insert into app.join_misses (kind, who, at) values ('browser', $1, $3), ('address', $2, $3)`,
        [input.browser, address, at],
      );

      if (input.returnCode !== undefined) {
        const [found] = await db.query<{
          student_id: string; name: string; class_id: string; class_name: string; archived: boolean; used: boolean; expired: boolean;
        }>(
          `select r.student_id, s.name, s.class_id, k.name as class_name,
                  k.archived_at is not null as archived, r.used_at is not null as used, r.expires_at <= $2 as expired
             from app.return_codes r
             join app.students s on s.id = r.student_id
             join app.classes k on k.id = s.class_id
            where r.code_hash = $1`,
          [hashSecret(input.returnCode!.trim().toUpperCase()), at],
        );
        if (!found || found.used || found.expired) {
          await recordMiss();
          return refused("bad_return_code", RETURN_CODE_REFUSED);
        }
        if (found.archived) fail("class_archived", "This class is archived. Ask your instructor.");
        const [used] = await db.query<{ student_id: string }>(
          `update app.return_codes set used_at = $2
            where student_id = $1 and used_at is null and expires_at > $2
           returning student_id`,
          [found.student_id, at],
        );
        if (!used) {
          await recordMiss();
          return refused("bad_return_code", RETURN_CODE_REFUSED);
        }
        // A new token replaces the old one, so the device that had it is signed out.
        const token = newToken();
        await db.query(`update app.students set token_hash = $2 where id = $1`, [found.student_id, hashSecret(token)]);
        return {
          token,
          student: { id: found.student_id, name: found.name },
          class: { id: found.class_id, name: found.class_name },
        };
      }

      const code = input.joinCode!.trim().toUpperCase();
      const [cls] = await db.query<{ id: string; name: string; archived: boolean }>(
        `select id, name, archived_at is not null as archived from app.classes where join_code = $1`,
        [code],
      );
      if (!cls) {
        await recordMiss();
        return refused("wrong_code", "That code does not match a class. Check it with your instructor.");
      }
      // A saved token of this class continues as its student: no name check, no new token, and no wrong try.
      const [own] = saved
        ? await db.query<{ id: string; name: string }>(
          `select id, name from app.students where token_hash = $1 and class_id = $2`,
          [hashSecret(saved), cls.id],
        )
        : [];
      if (own && cls.archived) fail("class_archived", "This class is archived. Ask your instructor.");
      if (own) return { token: saved!, student: { id: own.id, name: own.name }, class: { id: cls.id, name: cls.name } };
      if (input.name === undefined) fail("bad_request", BAD_FIELD);
      if (cls.archived) fail("class_archived", "This class is archived. Ask your instructor.");

      const token = newToken();
      const name = input.name;
      const [student] = await db.query<{ id: string }>(
        `insert into app.students (class_id, name, name_key, token_hash, created_at)
         values ($1, $2, $3, $4, $5)
         on conflict (class_id, name_key) do nothing
         returning id`,
        [cls.id, name, nameKey(name), hashSecret(token), at],
      );
      if (!student) {
        fail("name_taken", "That name is already used in this class. Ask your instructor for a return code.");
      }
      return { token, student: { id: student.id, name }, class: { id: cls.id, name: cls.name } };
    });
    if (isRefused(outcome)) fail(outcome.code, outcome.message);
    return c.json(outcome, 201);
  });

  app.get("/me", requireStudent(deps.db), async (c) => {
    const student = c.get("student")!;
    const now = deps.now();
    const [cls] = await deps.db.query<{ id: string; name: string; archived: boolean }>(
      `select id, name, archived_at is not null as archived from app.classes where id = $1`,
      [student.classId],
    );
    const assignments = await deps.db.query<{
      id: string; title: string; instructions: string; lang: "js" | "python"; calls: string[]; closes_at: Date | null;
    }>(
      `select id, title, instructions, lang, calls, closes_at from app.assignments where class_id = $1 order by created_at, id`,
      [student.classId],
    );
    // Finished rounds only. An open round is never shown here.
    const finished = await deps.db.query<{ assignment_id: string; n: number; size: number; right_count: number }>(
      `select assignment_id, n, size, right_count from app.rounds where student_id = $1 and status = 'finished' order by n`,
      [student.id],
    );
    const latest = await deps.db.query<{ assignment_id: string; status: string }>(
      `select distinct on (assignment_id) assignment_id, status from app.rounds where student_id = $1 order by assignment_id, n desc`,
      [student.id],
    );
    const reply: Me = {
      student: { id: student.id, name: student.name },
      class: { id: cls.id, name: cls.name, archived: cls.archived },
      assignments: assignments.map((a): StudentAssignment => {
        const last = latest.find((l) => l.assignment_id === a.id)?.status;
        const scores: RoundScore[] = finished
          .filter((f) => f.assignment_id === a.id)
          .map((f) => ({ n: f.n, size: f.size as 2 | 3, right: f.right_count }));
        return {
          id: a.id,
          title: a.title,
          instructions: a.instructions,
          lang: a.lang,
          calls: a.calls,
          closesAt: a.closes_at ? a.closes_at.toISOString() : null,
          closed: a.closes_at !== null && a.closes_at.getTime() <= now.getTime(),
          finished: scores,
          notice: last === "too_simple" || last === "used_up" ? last : null,
        };
      }),
    };
    return c.json(reply);
  });

  return app;
}
