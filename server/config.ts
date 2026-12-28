import type { Lang } from "../src/engine/contract";

export interface AppConfig {
  databaseUrl: string;
  supabaseUrl: string;
  supabasePublishableKey: string;
  trustProxy: boolean;
  port: number;
  version: string;
  languages: Lang[];
}

const REQUIRED = ["DATABASE_URL", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY"] as const;

/** Reads the settings from the environment. Names what is missing, never a value. */
export function loadConfig(env: NodeJS.ProcessEnv, version = "dev"): AppConfig {
  const missing = REQUIRED.filter((name) => !env[name]);
  if (missing.length > 0) throw new Error(`Missing settings: ${missing.join(", ")}. See .env.example.`);
  return {
    databaseUrl: env.DATABASE_URL as string,
    supabaseUrl: (env.SUPABASE_URL as string).replace(/\/+$/, ""),
    supabasePublishableKey: env.SUPABASE_PUBLISHABLE_KEY as string,
    trustProxy: env.TRUST_PROXY === "1",
    port: Number(env.PORT ?? 8787),
    version,
    // Which of these are served is decided by server/python.ts (see routes/health.ts).
    languages: ["js", "python"],
  };
}
