import type { ErrorCode } from "./api";

/** A reply that was not 2xx, or no reply at all (`code` null). `message` can be shown as it is. */
export class ApiFailure extends Error {
  constructor(readonly status: number | null, readonly code: ErrorCode | null, message: string, readonly retryAfterSeconds?: number) {
    super(message);
    this.name = "ApiFailure";
  }
}

const NETWORK = "Cannot reach the server. Check your connection and try again.";
const UNKNOWN = "Something went wrong. Try again.";

/** Calls the API. `token` is a Supabase access token (instructors) or a student token. */
export async function call<T>(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, options: { token?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method, headers, body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiFailure(null, null, NETWORK);
  }
  if (res.status === 204) return undefined as T;
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const error = (json as { error?: { code?: ErrorCode; message?: string; retryAfterSeconds?: number } } | null)?.error;
    throw new ApiFailure(res.status, error?.code ?? null, error?.message ?? UNKNOWN, error?.retryAfterSeconds);
  }
  return json as T;
}
