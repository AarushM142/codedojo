import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { Auth } from "./deps";

/** Only public-key algorithms. HS256 with the public key as a secret is refused. */
const ALGORITHMS = ["RS256", "RS384", "RS512", "PS256", "PS384", "PS512", "ES256", "ES384", "ES512", "EdDSA"];

/**
 * Checks Supabase access tokens. Any failure is a refused token: the reason is not passed on,
 * so the caller sees only "sign in again". `keys` is replaced in tests by a local key set.
 */
export function createAuth(supabaseUrl: string, keys?: JWTVerifyGetKey): Auth {
  const base = supabaseUrl.replace(/\/+$/, "");
  const issuer = `${base}/auth/v1`;
  const getKey = keys ?? createRemoteJWKSet(new URL("/auth/v1/.well-known/jwks.json", base));
  return {
    async instructor(token: string) {
      try {
        const { payload } = await jwtVerify(token, getKey, { issuer, audience: "authenticated", algorithms: ALGORITHMS });
        if (typeof payload.sub !== "string" || payload.sub === "") return null;
        if (typeof payload.email !== "string" || payload.email === "") return null;
        if (payload.is_anonymous === true) return null;
        return { id: payload.sub };
      } catch {
        return null;
      }
    },
  };
}
