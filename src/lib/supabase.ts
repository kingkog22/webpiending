import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

declare global {
  interface ImportMetaEnv {
    readonly VITE_SUPABASE_URL?: string;
    readonly VITE_SUPABASE_ANON_KEY?: string;
  }
}

export interface SupabaseEnvConfig {
  url: string;
  anonKey: string;
}

/**
 * Checks whether a key looks like a privileged secret / service_role key
 * that must never be used in browser code.
 */
export function isForbiddenSecretKey(key: string): boolean {
  const trimmed = key.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("sb_secret_")) return true;
  // Check JWT payload role if the key is a 3-part JWT
  const parts = trimmed.split(".");
  if (parts.length === 3 && parts[1]) {
    try {
      const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      const json = atob(base64);
      const payload = JSON.parse(json) as { role?: unknown };
      if (payload.role === "service_role") return true;
    } catch {
      // Ignore malformed base64/JSON
    }
  }
  return false;
}

/**
 * Validates raw environment variables for Supabase client initialization.
 * Returns null if missing, placeholder, or unsafe.
 */
export function resolveSupabaseConfig(
  rawUrl: string | undefined = import.meta.env.VITE_SUPABASE_URL,
  rawAnonKey: string | undefined = import.meta.env.VITE_SUPABASE_ANON_KEY,
): SupabaseEnvConfig | null {
  const url = (rawUrl ?? "")
    .trim()
    .replace(/\/rest\/v1\/?$/i, "")
    .replace(/\/+$/, "");
  const anonKey = (rawAnonKey ?? "").trim();

  if (!url || !anonKey) return null;
  if (!/^https?:\/\/.+/i.test(url)) return null;

  if (isForbiddenSecretKey(anonKey)) {
    console.error(
      "[Supabase] Refusing to initialize client: service_role or secret key detected in frontend environment.",
    );
    return null;
  }

  return { url, anonKey };
}

/**
 * Creates a configured SupabaseClient instance or returns null when env vars are not set.
 */
export function createSupabaseBrowserClient(
  config: SupabaseEnvConfig | null = resolveSupabaseConfig(),
): SupabaseClient<Database> | null {
  if (!config) return null;
  return createClient<Database>(config.url, config.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
}

const activeConfig = resolveSupabaseConfig();

/** True when valid VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are present. */
export const isSupabaseConfigured: boolean = activeConfig !== null;

/**
 * Singleton Supabase client for the browser/app.
 * Null when environment variables are not yet configured, allowing existing local/demo features to keep working.
 */
export const supabase: SupabaseClient<Database> | null = createSupabaseBrowserClient(activeConfig);

