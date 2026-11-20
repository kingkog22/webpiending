import { describe, expect, it, vi } from "vitest";
import {
  createSupabaseBrowserClient,
  isForbiddenSecretKey,
  resolveSupabaseConfig,
} from "./supabase";

describe("Supabase environment & client initialization", () => {
  it("returns null when URL or anonKey is empty", () => {
    expect(resolveSupabaseConfig("", "")).toBeNull();
    expect(resolveSupabaseConfig("https://example.supabase.co", "")).toBeNull();
    expect(resolveSupabaseConfig("", "anon-key")).toBeNull();
    expect(createSupabaseBrowserClient(null)).toBeNull();
  });

  it("returns null when URL is not http/https", () => {
    expect(resolveSupabaseConfig("not-a-url", "anon-key")).toBeNull();
  });

  it("rejects sb_secret_ and service_role JWT keys in frontend", () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(isForbiddenSecretKey("sb_secret_12345")).toBe(true);

    // Fake JWT with {"role":"service_role"} payload (eyJyb2xlIjoic2VydmljZV9yb2xlIn0=)
    const serviceRoleJwt = "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.sig";
    expect(isForbiddenSecretKey(serviceRoleJwt)).toBe(true);
    expect(resolveSupabaseConfig("https://example.supabase.co", serviceRoleJwt)).toBeNull();
    errSpy.mockRestore();
  });

  it("creates a Supabase client when valid URL and public anon or publishable key are provided", () => {
    // Fake JWT with {"role":"anon"} payload (eyJyb2xlIjoiYW5vbiJ9)
    const anonJwt = "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.sig";
    const cfg = resolveSupabaseConfig("https://example.supabase.co", anonJwt);
    expect(cfg).toEqual({
      url: "https://example.supabase.co",
      anonKey: anonJwt,
    });
    const client = createSupabaseBrowserClient(cfg);
    expect(client).not.toBeNull();
    expect(typeof client?.auth.getSession).toBe("function");

    // Also supports Supabase publishable key format (sb_publishable_*) and strips trailing /rest/v1/
    const pubCfg = resolveSupabaseConfig(
      "https://example.supabase.co/rest/v1/",
      "sb_publishable_abc123",
    );
    expect(pubCfg).toEqual({
      url: "https://example.supabase.co",
      anonKey: "sb_publishable_abc123",
    });
  });
});

