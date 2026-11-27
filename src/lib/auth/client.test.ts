import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { createSupabaseAuthClient, mapSupabaseAuthError } from "./client";

function createMockSupabase(overrides: Record<string, unknown> = {}) {
  const upsertMock = vi.fn().mockResolvedValue({ data: null, error: null });
  const maybeSingleMock = vi.fn().mockResolvedValue({ data: { nickname: "웹피유저" }, error: null });
  const eqMock = vi.fn().mockReturnValue({ maybeSingle: maybeSingleMock });
  const selectMock = vi.fn().mockReturnValue({ eq: eqMock });
  const fromMock = vi.fn().mockReturnValue({
    upsert: upsertMock,
    select: selectMock,
  });

  const unsubscribeMock = vi.fn();
  const authMock = {
    signInWithPassword: vi.fn().mockResolvedValue({
      data: { user: { id: "u-1", email: "user@example.com" }, session: { access_token: "tok" } },
      error: null,
    }),
    signUp: vi.fn().mockResolvedValue({
      data: {
        user: { id: "u-1", email: "user@example.com", identities: [{ id: "id-1" }] },
        session: { user: { id: "u-1", email: "user@example.com" } },
      },
      error: null,
    }),
    signInWithOAuth: vi.fn().mockResolvedValue({ data: {}, error: null }),
    signOut: vi.fn().mockResolvedValue({ error: null }),
    resetPasswordForEmail: vi.fn().mockResolvedValue({ data: {}, error: null }),
    updateUser: vi.fn().mockResolvedValue({ data: { user: { id: "u-1" } }, error: null }),
    getSession: vi.fn().mockResolvedValue({
      data: { session: { user: { id: "u-1", email: "user@example.com" } } },
      error: null,
    }),
    onAuthStateChange: vi.fn().mockImplementation((cb) => {
      cb("SIGNED_IN", { user: { id: "u-1", email: "user@example.com" } });
      return { data: { subscription: { unsubscribe: unsubscribeMock } } };
    }),
    ...overrides,
  };

  const rpcMock = vi.fn().mockResolvedValue({ data: true, error: null });

  const client = {
    auth: authMock,
    from: fromMock,
    rpc: rpcMock,
  } as unknown as SupabaseClient<Database>;

  return { client, authMock, fromMock, upsertMock, maybeSingleMock, rpcMock, unsubscribeMock };
}

describe("Step 4: Supabase Auth client & Korean error mapping", () => {
  it("handles signUp when email confirmation is OFF (immediate session -> needsEmailConfirm: false)", async () => {
    const { client, authMock } = createMockSupabase();
    const auth = createSupabaseAuthClient(client);

    const res = await auth.signUp("test@example.com", "pass1234");
    expect(res).toEqual({ ok: true, data: { needsEmailConfirm: false } });
    expect(authMock.signUp).toHaveBeenCalledWith(
      expect.objectContaining({ email: "test@example.com", password: "pass1234" }),
    );
  });

  it("handles signUp when email confirmation is ON (session null -> needsEmailConfirm: true)", async () => {
    const { client } = createMockSupabase({
      signUp: vi.fn().mockResolvedValue({
        data: {
          user: { id: "u-2", email: "confirm@example.com", identities: [{ id: "id-2" }] },
          session: null,
        },
        error: null,
      }),
    });
    const auth = createSupabaseAuthClient(client);

    const res = await auth.signUp("confirm@example.com", "pass1234");
    expect(res).toEqual({ ok: true, data: { needsEmailConfirm: true } });
  });

  it("detects duplicate email on signUp both from error and empty identities array", async () => {
    const { client: clientEmptyIdentities } = createMockSupabase({
      signUp: vi.fn().mockResolvedValue({
        data: {
          user: { id: "u-dup", email: "dup@example.com", identities: [] },
          session: null,
        },
        error: null,
      }),
    });
    const auth1 = createSupabaseAuthClient(clientEmptyIdentities);
    const res1 = await auth1.signUp("dup@example.com", "pass1234");
    expect(res1).toEqual({
      ok: false,
      reason: "taken",
      message: "이미 가입된 이메일이에요. 로그인해 주세요.",
    });

    const { client: clientError } = createMockSupabase({
      signUp: vi.fn().mockResolvedValue({
        data: { user: null, session: null },
        error: { code: "user_already_exists", message: "User already registered" },
      }),
    });
    const auth2 = createSupabaseAuthClient(clientError);
    const res2 = await auth2.signUp("dup@example.com", "pass1234");
    expect(res2).toEqual({
      ok: false,
      reason: "taken",
      message: "이미 가입된 이메일이에요. 로그인해 주세요.",
    });
  });

  it("handles signIn success and maps invalid login credentials to Korean message", async () => {
    const { client } = createMockSupabase();
    const auth = createSupabaseAuthClient(client);
    expect(await auth.signIn("user@example.com", "pass1234")).toEqual({ ok: true, data: undefined });

    const { client: badClient } = createMockSupabase({
      signInWithPassword: vi.fn().mockResolvedValue({
        data: { user: null, session: null },
        error: { code: "invalid_credentials", message: "Invalid login credentials" },
      }),
    });
    const badAuth = createSupabaseAuthClient(badClient);
    expect(await badAuth.signIn("user@example.com", "wrong1234")).toEqual({
      ok: false,
      reason: "invalid",
      message: "이메일 또는 비밀번호가 올바르지 않아요.",
    });
  });

  it("handles signOut, requestPasswordReset, and updatePassword", async () => {
    const { client, authMock } = createMockSupabase();
    const auth = createSupabaseAuthClient(client);

    expect(await auth.signOut()).toEqual({ ok: true, data: undefined });
    expect(authMock.signOut).toHaveBeenCalledTimes(1);

    expect(await auth.requestPasswordReset("user@example.com")).toEqual({
      ok: true,
      data: undefined,
    });
    expect(authMock.resetPasswordForEmail).toHaveBeenCalledTimes(1);

    expect(await auth.updatePassword("newpass123")).toEqual({ ok: true, data: undefined });
    expect(authMock.updateUser).toHaveBeenCalledWith({ password: "newpass123" });
  });

  it("handles signInWithGoogle OAuth redirect to origin + '/' and maps Google OAuth errors to Korean messages", async () => {
    const { client, authMock } = createMockSupabase();
    const auth = createSupabaseAuthClient(client);

    const res = await auth.signInWithGoogle();
    expect(res).toEqual({ ok: true, data: undefined });
    expect(authMock.signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/` },
    });

    const { client: disabledClient } = createMockSupabase({
      signInWithOAuth: vi.fn().mockResolvedValue({
        data: {},
        error: { code: "provider_disabled", message: "Unsupported provider: provider is not enabled" },
      }),
    });
    const disabledAuth = createSupabaseAuthClient(disabledClient);
    expect(await disabledAuth.signInWithGoogle()).toEqual({
      ok: false,
      reason: "error",
      message: "Google 로그인이 아직 활성화되지 않았어요. Supabase 설정을 확인해 주세요.",
    });

    expect(mapSupabaseAuthError({ code: "access_denied", message: "access_denied" })).toEqual({
      reason: "invalid",
      message: "Google 로그인이 취소되었어요. 다시 시도해 주세요.",
    });
  });

  it("handles getSession, onAuthStateChange, currentNickname, checkNickname, and setNickname", async () => {
    const { client, rpcMock, upsertMock, unsubscribeMock } = createMockSupabase();
    const auth = createSupabaseAuthClient(client);

    expect(await auth.getSession()).toEqual({ id: "u-1", email: "user@example.com" });
    expect(await auth.currentNickname()).toBe("웹피유저");

    expect(await auth.checkNickname("새닉네임")).toEqual({ ok: true, data: { available: true } });
    expect(rpcMock).toHaveBeenCalledWith("check_nickname_available", { target_nickname: "새닉네임" });

    expect(await auth.setNickname("새닉네임")).toEqual({ ok: true, data: undefined });
    expect(upsertMock).toHaveBeenCalledWith({ id: "u-1", nickname: "새닉네임" }, { onConflict: "id" });

    const events: string[] = [];
    const unsub = auth.onAuthStateChange((u, ev) => {
      if (u) events.push(`${ev}:${u.id}`);
    });
    expect(events).toEqual(["SIGNED_IN:u-1"]);
    unsub();
    expect(unsubscribeMock).toHaveBeenCalledTimes(1);
  });

  it("maps PostgreSQL 23505 unique_violation, PGRST202, and rate limits to friendly Korean messages", () => {
    expect(mapSupabaseAuthError({ code: "23505", message: "duplicate key value violates unique constraint" })).toEqual({
      reason: "taken",
      message: "이미 사용 중인 닉네임이에요.",
    });
    expect(mapSupabaseAuthError({ code: "PGRST202", message: "Could not find the function public.check_nickname_available" })).toEqual({
      reason: "error",
      message: "서버에서 닉네임 확인 함수를 찾을 수 없어요. Supabase SQL Editor에서 최신 schema.sql을 실행해 주세요.",
    });
    expect(mapSupabaseAuthError({ status: 429, message: "Email rate limit exceeded" })).toEqual({
      reason: "error",
      message: "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.",
    });
  });

  it("blocks checkNickname with a friendly message if the user is not logged in (prevents anon 404 RPC call)", async () => {
    const { client, rpcMock } = createMockSupabase({
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
    });
    const auth = createSupabaseAuthClient(client);
    const res = await auth.checkNickname("새닉네임");
    expect(res).toEqual({
      ok: false,
      reason: "invalid",
      message: "로그인이 필요해요. 로그인 후 닉네임을 설정해 주세요.",
    });
    expect(rpcMock).not.toHaveBeenCalled();
  });
});

