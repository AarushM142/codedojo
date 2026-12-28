import { createHash } from "node:crypto";
import type { Context, MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import type { z } from "zod";
import type { Auth, Db, Vars } from "./deps";
import type { ErrorCode } from "../src/class/api";

/** The status for each error code. The browser reads only `code` and `message`. */
export const STATUS: Record<ErrorCode, number> = {
  bad_request: 400, sign_in: 401, not_found: 404, too_large: 413, server: 500,
  code_unusable: 422, too_few_rounds: 422, locked: 409,
  wrong_code: 404, class_archived: 410, name_taken: 409, bad_return_code: 410, too_many_tries: 429,
  assignment_closed: 403, round_running: 409, wrong_step: 409, busy: 503,
};

/** Thrown by `fail`. app.ts turns it into the ApiError reply. */
export class HttpError extends Error {
  constructor(readonly code: ErrorCode, message: string, readonly retryAfterSeconds?: number) {
    super(message);
    this.name = "HttpError";
  }
}

/** Stops the request with an error code and a plain message the browser can show as it is. */
export function fail(code: ErrorCode, message: string, retryAfterSeconds?: number): never {
  throw new HttpError(code, message, retryAfterSeconds);
}

export const BODY_LIMIT = 32 * 1024;

/** Reads the JSON body and checks it against the schema. Unknown fields are refused. */
export function body<S extends z.ZodObject>(schema: S): (c: Context) => Promise<z.output<S>> {
  const strict = schema.strict();
  return async (c: Context) => {
    const declared = Number(c.req.header("content-length") ?? 0);
    if (declared > BODY_LIMIT) fail("too_large", "The request is too large.");
    const text = await readLimited(c.req.raw.body);
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      fail("bad_request", "The request is not valid JSON.");
    }
    const checked = strict.safeParse(json);
    if (!checked.success) fail("bad_request", "The request has a field that is missing, the wrong type or not allowed.");
    return checked.data as z.output<S>;
  };
}

async function readLimited(stream: ReadableStream<Uint8Array> | null): Promise<string> {
  if (!stream) return "";
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > BODY_LIMIT) {
      await reader.cancel();
      fail("too_large", "The request is too large.");
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

function bearer(c: Context): string | null {
  const header = c.req.header("authorization") ?? "";
  const match = /^Bearer (.+)$/.exec(header);
  return match ? match[1].trim() : null;
}

/** Only a Supabase access token of an instructor gets through. */
export function requireInstructor(auth: Auth): MiddlewareHandler<{ Variables: Partial<Vars> }> {
  return createMiddleware<{ Variables: Partial<Vars> }>(async (c, next) => {
    const token = bearer(c);
    const who = token ? await auth.instructor(token) : null;
    if (!who) fail("sign_in", "Sign in again to continue.");
    c.set("instructor", who);
    await next();
  });
}

/** Only a student's token from joining gets through. The token is stored as a SHA-256 hash. */
export function requireStudent(db: Db): MiddlewareHandler<{ Variables: Partial<Vars> }> {
  return createMiddleware<{ Variables: Partial<Vars> }>(async (c, next) => {
    const token = bearer(c);
    if (!token) fail("sign_in", "Join the class again to continue.");
    const hash = createHash("sha256").update(token).digest("hex");
    const rows = await db.query<{ id: string; class_id: string; name: string }>(
      "select id, class_id, name from app.students where token_hash = $1",
      [hash],
    );
    const found = rows[0];
    if (!found) fail("sign_in", "Join the class again to continue.");
    c.set("student", { id: found.id, classId: found.class_id, name: found.name });
    await next();
  });
}
