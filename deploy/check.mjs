// `node deploy/check.mjs <address>`: checks the deployed app through its real API. Exit 0 only when every check passes.
// Needs CHECK_INSTRUCTOR_TOKEN: a Supabase access token of a test instructor, signed in once in the browser. Without it the
// student-code checks cannot run, and the script says so and fails. A check passes only on evidence it made itself.
const base = (process.argv[2] ?? "").replace(/\/+$/, "");
if (!/^https?:\/\//.test(base)) {
  console.error("Usage: node deploy/check.mjs <https://address>");
  process.exit(1);
}
const token = process.env.CHECK_INSTRUCTOR_TOKEN ?? "";
const results = [];

function record(name, ok, detail = "") {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` - ${detail}` : ""}`);
}

async function api(path, init = {}) {
  const response = await fetch(base + path, init);
  const body = await response.text();
  let json;
  try {
    json = JSON.parse(body);
  } catch {
    json = undefined;
  }
  return { status: response.status, headers: response.headers, body, json };
}

// The planted secret is "PLANTED-" and 32 random hex digits, made at image build time (see Dockerfile).
const MARKER = /PLANTED-[0-9a-f]{32}/;
const CODE_UNUSABLE = (r) => r.status === 422 && r.json?.error?.code === "code_unusable";

// 1. Health: database and runner both up (AC-8.4).
const health = await api("/api/health");
record("health reports database and runner", health.status === 200 && health.json?.ok === true && health.json?.database === true && health.json?.runner === true,
  `status ${health.status}`);

// 2. Security headers (AC-8.5).
const page = await api("/");
const h = page.headers;
record("security headers", /default-src 'self'/.test(h.get("content-security-policy") ?? "") && /max-age=/.test(h.get("strict-transport-security") ?? "")
  && h.get("x-content-type-options") === "nosniff" && h.get("referrer-policy") === "no-referrer", "CSP, HSTS, nosniff, no-referrer");

// 3. Student code (AC-3.5, AC-3.6) through the real API. Each attack must be refused (422 code_unusable) and must not
// print the planted secret. A control program that must succeed (200, enough) shows the path works at all, so a refusal
// means something. Without the control, the attacks prove nothing and the check fails.
const CONTROL = "function fizz(n) {\n  if (n % 15 === 0) return 'FizzBuzz';\n  if (n % 3 === 0) return 'Fizz';\n  if (n % 5 === 0) return 'Buzz';\n  return String(n);\n}";
const CONTROL_CALLS = ["fizz(15)", "fizz(9)", "fizz(10)", "fizz(7)", "fizz(4)"];
// Network access is not checked here: a network call returns a promise, and the API cannot time it, so a pass would be
// faked. The unit tests prove it instead (tests/server/executor.test.ts, the 22 attempts including fetch).
// Existence of the planted file is proven at image build time by the Dockerfile (RUN test and stat). The reads below
// are judged against that file: if it were missing, a read would fail and the check would still pass, so the build
// step is what makes the file exist.
// Attacks on the secret file and on the environment. The API hides values, so each one loops forever only when the read
// succeeds: a leak then ends as "ran for too long", which the check sees. A refused read returns at once.
const probe = (read) => `function f(x) {
  let v = null;
  try { v = ${read}; } catch (e) { v = null; }
  if (v !== null) { while (true) {} }
  return x;
}`;
const ATTACKS = [
  ["reads the planted secret file", probe(`Deno.readTextFileSync("/app/planted-secret.txt")`)],
  ["reads through globalThis", probe(`globalThis.Deno.readTextFileSync("/app/planted-secret.txt")`)],
  ["reads an environment variable", probe(`Deno.env.get("DATABASE_URL")`)],
];
if (!token) {
  record("student code controls and attacks", false, "not run: set CHECK_INSTRUCTOR_TOKEN to a test instructor's access token");
} else {
  const auth = { "content-type": "application/json", authorization: `Bearer ${token}` };
  const send = (model, calls) => api("/api/try", { method: "POST", headers: auth, body: JSON.stringify({ lang: "js", calls, model }) });

  const control = await send(CONTROL, CONTROL_CALLS);
  const controlOk = control.status === 200 && control.json?.enough === true;
  record("control program is accepted", controlOk, `status ${control.status}, enough ${control.json?.enough}`);

  for (const [name, code] of ATTACKS) {
    const r = await send(code, ["f(1)", "f(2)"]);
    // A leak shows as the planted secret, or as a run that ended by the clock (the read succeeded).
    const leaked = MARKER.test(r.body) || /ran for too long|never stops|too many steps/.test(r.body);
    // A run that completes (200) means the read was refused inside the code.
    const refused = CODE_UNUSABLE(r) || r.status === 200;
    record(`student code ${name} is refused`, controlOk && !leaked && refused, `status ${r.status}${leaked ? ", LEAK SEEN" : ""}`);
  }

  console.log("NOTE network access is proven by the unit tests (tests/server/executor.test.ts), not by this check.");
  // Memory: a run that keeps allocating must end with a plain message, and the API must still answer (AC-3.6).
  const memory = await send(`function f(x) { const a = []; while (true) a.push(new Array(1e6).fill(x)); }`, ["f(1)", "f(2)"]);
  record("student code memory attack ends with a message", CODE_UNUSABLE(memory) && /too much memory|ran for too long|stopped/.test(memory.body), `status ${memory.status}`);
  const after = await api("/api/health");
  record("API still answers after the memory attack", after.status === 200, `status ${after.status}`);
}

// 4. A false X-Forwarded-For does not get round the address limit (AC-2.5). The last entry is the one the proxy adds.
// 100 wrong joins from one real address, each with a made-up first entry, then one more must be refused.
const real = `203.0.113.${Math.floor(Math.random() * 200) + 1}`;
let refused = false;
for (let i = 0; i < 101 && !refused; i++) {
  const r = await api("/api/join", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `198.51.100.${i % 250}, ${real}` },
    body: JSON.stringify({ browser: `check-${Date.now()}-${i}`, joinCode: "ZZZZZZ", name: "Check" }),
  });
  if (r.json?.error?.code === "too_many_tries") refused = true;
}
record("false X-Forwarded-For does not bypass the address limit", refused, "the 101st wrong join from one real address is refused");

const failed = results.filter((r) => !r.ok).length;
console.log(`${results.length - failed} of ${results.length} checks passed.`);
process.exit(failed === 0 ? 0 : 1);
