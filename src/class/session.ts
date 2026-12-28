import { createClient, isAuthApiError, type SupabaseClient } from "@supabase/supabase-js";
import { ApiFailure, call } from "./client";
import type { Config } from "./api";
import { announceAccount, sayOnNextPage, teacherStored } from "../account";

let client: Promise<SupabaseClient> | undefined;

/**
 * The Supabase client for instructors. It is made only on the class pages (the page loads this file lazily).
 * PKCE: the return from Google carries a code, which the client exchanges and then takes out of the address.
 * A failed start is forgotten, so the next try starts again.
 */
export function supabase(): Promise<SupabaseClient> {
  client ??= call<Config>("GET", "/config").then((config) => {
    const made = createClient(config.supabaseUrl, config.supabasePublishableKey, {
      auth: { flowType: "pkce", detectSessionInUrl: true, persistSession: true, autoRefreshToken: true },
    });
    // A sign-in that finishes after the page loaded (the code exchange) reaches the menu and the settings page at once.
    made.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT") announceAccount();
    });
    return made;
  });
  client.catch(() => { client = undefined; });
  return client;
}

/** Sends the browser to Google. Resolves only if the browser could not be sent. */
export async function signInWithGoogle(): Promise<void> {
  const { error } = await (await supabase()).auth.signInWithOAuth({
    provider: "google", options: { redirectTo: `${location.origin}/#/teach` },
  });
  if (error) throw error;
}

/** Removes the stored teacher session from this browser. Only the keys are matched; nothing is read from them. */
function forgetStoredSession(): void {
  try {
    for (const key of Object.keys(localStorage)) {
      if (/^sb-.*-auth-token$/.test(key)) localStorage.removeItem(key);
    }
  } catch {
    // Storage is off: there is no stored session to remove.
  }
}

/**
 * Signs out in this browser only. Other devices keep their sessions. The client forgets the session before it tells
 * the server, so a lost connection still signs out here. If the server cannot even be reached to start the client,
 * the stored session is removed here anyway. It throws only if the session is still in this browser.
 */
export async function signOut(): Promise<void> {
  let auth: SupabaseClient["auth"];
  try {
    auth = (await supabase()).auth;
  } catch {
    forgetStoredSession();
    announceAccount();
    return;
  }
  const { error } = await auth.signOut({ scope: "local" });
  announceAccount();
  if (error && await accessToken()) throw error;
}

/**
 * Signs out here, then sends the page to #/teach with "You are signed out." Used by the menu, the settings page and
 * the teach page. Nothing from the class is left on screen, because the class page is replaced by the sign-in page.
 */
export async function logOutHere(): Promise<void> {
  try {
    await signOut();
    sayOnNextPage({ tone: "status", text: "You are signed out." });
  } catch {
    sayOnNextPage({ tone: "alert", text: "Could not sign out. Try again." });
  }
  location.hash = "#/teach";
  announceAccount();
}

/** The instructor's access token, or null when nobody is signed in. */
export async function accessToken(): Promise<string | null> {
  const { data } = await (await supabase()).auth.getSession();
  const token = data.session?.access_token ?? null;
  // A stored session that the client cannot use is removed, so the menu stops offering Log out.
  if (!token && teacherStored()) {
    forgetStoredSession();
    announceAccount();
  }
  return token;
}

/** The email address of the signed-in instructor, or null when nobody is signed in. */
export async function teacherEmail(): Promise<string | null> {
  if (!(await accessToken())) return null;
  const { data } = await (await supabase()).auth.getSession();
  return data.session?.user.email ?? null;
}

/** Calls the API as the signed-in instructor. Without a session the reply is `sign_in`, as the API would say. */
export async function teacherCall<T>(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T> {
  const token = await accessToken();
  if (!token) throw new ApiFailure(401, "sign_in", "Sign in again to continue.");
  try {
    return await call<T>(method, path, { token, body });
  } catch (error) {
    if (!(error instanceof ApiFailure) || error.code !== "sign_in") throw error;
    // The API refused the session, so Supabase is asked for a new one. If Supabase says it is dead, it is removed here,
    // because the client keeps it until it expires, and the menu corrects itself. If Supabase cannot be reached or is
    // busy, the session is kept: a short loss of connection signs nobody out.
    const { data, error: refused } = await (await supabase()).auth.refreshSession();
    if (isAuthApiError(refused) && refused.status < 500 && refused.status !== 429) {
      forgetStoredSession();
      announceAccount();
    }
    if (!data.session) throw error;
    return call<T>(method, path, { token: data.session.access_token, body });
  }
}
