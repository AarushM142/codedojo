import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { ApiFailure, call } from "./client";
import type { Config } from "./api";

let client: Promise<SupabaseClient> | undefined;

/**
 * The Supabase client for instructors. It is made only on the class pages (the page loads this file lazily).
 * PKCE: the return from Google carries a code, which the client exchanges and then takes out of the address.
 */
export function supabase(): Promise<SupabaseClient> {
  client ??= call<Config>("GET", "/config").then((config) => createClient(config.supabaseUrl, config.supabasePublishableKey, {
    auth: { flowType: "pkce", detectSessionInUrl: true, persistSession: true, autoRefreshToken: true },
  }));
  return client;
}

/** Sends the browser to Google. Resolves only if the browser could not be sent. */
export async function signInWithGoogle(): Promise<void> {
  const { error } = await (await supabase()).auth.signInWithOAuth({
    provider: "google", options: { redirectTo: `${location.origin}/#/teach` },
  });
  if (error) throw error;
}

/**
 * Signs out in this browser only. Other devices keep their sessions. The client forgets the session before it tells
 * the server, so a lost connection still signs out here. It throws only if the session is still in this browser.
 */
export async function signOut(): Promise<void> {
  const { error } = await (await supabase()).auth.signOut({ scope: "local" });
  if (error && await accessToken()) throw error;
}

/** The instructor's access token, or null when nobody is signed in. */
export async function accessToken(): Promise<string | null> {
  const { data } = await (await supabase()).auth.getSession();
  return data.session?.access_token ?? null;
}

/** Calls the API as the signed-in instructor. Without a session the reply is `sign_in`, as the API would say. */
export async function teacherCall<T>(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T> {
  const token = await accessToken();
  if (!token) throw new ApiFailure(401, "sign_in", "Sign in again to continue.");
  return call<T>(method, path, { token, body });
}
