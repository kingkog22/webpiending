import { useCallback, useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { useStore } from "@/lib/store";
import { supabase } from "@/lib/supabase";
import { validateEmail, validateNickname, validatePassword } from "./validation";

/**
 * Account backend boundary. Screens call only `authClient`; swap `activeAuth`
 * for a real implementation (email + Google OAuth, nickname table with UNIQUE)
 * without touching UI. Passwords are never stored by this layer.
 */
export type AuthFailureReason = "not_connected" | "invalid" | "taken" | "error";

export type AuthResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; reason: AuthFailureReason; message: string };

export interface AuthSessionUser {
  id: string;
  email: string | null;
}

export type AuthStateEvent =
  | "INITIAL_SESSION"
  | "SIGNED_IN"
  | "SIGNED_OUT"
  | "PASSWORD_RECOVERY"
  | "TOKEN_REFRESHED"
  | "USER_UPDATED"
  | (string & {});

export interface AuthClient {
  readonly connected: boolean;
  signIn(email: string, password: string): Promise<AuthResult>;
  signUp(email: string, password: string): Promise<AuthResult<{ needsEmailConfirm: boolean }>>;
  signInWithGoogle(): Promise<AuthResult>;
  signOut(): Promise<AuthResult>;
  requestPasswordReset(email: string): Promise<AuthResult>;
  updatePassword(newPassword: string): Promise<AuthResult>;
  /** true = available. Must come from the real DB, never guessed. */
  checkNickname(nickname: string): Promise<AuthResult<{ available: boolean }>>;
  setNickname(nickname: string): Promise<AuthResult>;
  /** null until a session exists; used to skip the nickname screen once set. */
  currentNickname(): Promise<string | null>;
  /** Returns currently authenticated session user or null. */
  getSession(): Promise<AuthSessionUser | null>;
  /** Subscribes to auth session state changes. Returns an unsubscribe function. */
  onAuthStateChange(
    listener: (user: AuthSessionUser | null, event: AuthStateEvent) => void,
  ): () => void;
}

export const NOT_CONNECTED_MESSAGE =
  "회원 기능은 아직 연결 준비 중이에요. 지금은 로그인 없이 웹피엔딩을 이용할 수 있어요.";

const notConnected = async () => ({
  ok: false as const,
  reason: "not_connected" as const,
  message: NOT_CONNECTED_MESSAGE,
});

/** Placeholder when Supabase env vars are not configured: every call honestly reports "not connected". */
export const pendingAuth: AuthClient = {
  connected: false,
  signIn: notConnected,
  signUp: notConnected,
  signInWithGoogle: notConnected,
  signOut: notConnected,
  requestPasswordReset: notConnected,
  updatePassword: notConnected,
  checkNickname: notConnected,
  setNickname: notConnected,
  currentNickname: async () => null,
  getSession: async () => null,
  onAuthStateChange: () => () => {},
};

interface ErrorLike {
  code?: string;
  message?: string;
  status?: number;
}

/**
 * Maps Supabase Auth / PostgREST errors to user-friendly Korean messages.
 */
export function mapSupabaseAuthError(err: unknown): {
  reason: Exclude<AuthFailureReason, "not_connected">;
  message: string;
} {
  const e = (err ?? {}) as ErrorLike;
  const code = (e.code ?? "").toLowerCase();
  const msg = (e.message ?? "").toLowerCase();
  const status = e.status;

  if (
    code === "invalid_credentials" ||
    msg.includes("invalid login credentials") ||
    msg.includes("invalid email or password")
  ) {
    return { reason: "invalid", message: "이메일 또는 비밀번호가 올바르지 않아요." };
  }

  if (code === "email_not_confirmed" || msg.includes("email not confirmed")) {
    return {
      reason: "invalid",
      message: "아직 이메일 인증이 완료되지 않았어요. 메일함을 확인해 주세요.",
    };
  }

  if (
    code === "user_already_exists" ||
    code === "email_exists" ||
    msg.includes("user already registered") ||
    msg.includes("already been registered")
  ) {
    return { reason: "taken", message: "이미 가입된 이메일이에요. 로그인해 주세요." };
  }

  if (code === "same_password" || msg.includes("new password should be different")) {
    return { reason: "invalid", message: "이전과 다른 새 비밀번호를 입력해 주세요." };
  }

  if (
    code === "weak_password" ||
    msg.includes("password should be at least") ||
    msg.includes("password should be")
  ) {
    return {
      reason: "invalid",
      message: "비밀번호는 영문과 숫자를 포함해 8자 이상이어야 해요.",
    };
  }

  if (
    code === "23505" ||
    msg.includes("duplicate key") ||
    msg.includes("profiles_nickname_key")
  ) {
    return { reason: "taken", message: "이미 사용 중인 닉네임이에요." };
  }

  if (
    code === "42501" ||
    code === "session_not_found" ||
    msg.includes("authentication required") ||
    msg.includes("auth session missing") ||
    msg.includes("jwt expired")
  ) {
    return { reason: "invalid", message: "로그인이 필요해요. 다시 로그인해 주세요." };
  }

  if (
    code === "pgrst202" ||
    msg.includes("could not find the function") ||
    msg.includes("schema cache")
  ) {
    return {
      reason: "error",
      message: "서버에서 닉네임 확인 함수를 찾을 수 없어요. Supabase SQL Editor에서 최신 schema.sql을 실행해 주세요.",
    };
  }

  if (
    status === 429 ||
    code.includes("rate_limit") ||
    msg.includes("rate limit") ||
    msg.includes("for security purposes, you can only request this")
  ) {
    return { reason: "error", message: "요청이 너무 많아요. 잠시 후 다시 시도해 주세요." };
  }

  if (
    code === "validation_failed" ||
    msg.includes("unable to validate email address") ||
    msg.includes("invalid format")
  ) {
    return { reason: "invalid", message: "올바른 이메일 형식이 아니에요." };
  }

  if (
    code === "provider_disabled" ||
    code === "oauth_provider_not_supported" ||
    msg.includes("unsupported provider") ||
    msg.includes("provider is not enabled")
  ) {
    return {
      reason: "error",
      message: "Google 로그인이 아직 활성화되지 않았어요. Supabase 설정을 확인해 주세요.",
    };
  }

  if (
    code === "access_denied" ||
    code === "user_cancelled" ||
    msg.includes("access_denied") ||
    msg.includes("user cancelled")
  ) {
    return {
      reason: "invalid",
      message: "Google 로그인이 취소되었어요. 다시 시도해 주세요.",
    };
  }

  if (
    code === "bad_oauth_callback" ||
    code === "bad_oauth_state" ||
    msg.includes("bad_oauth") ||
    msg.includes("invalid_grant")
  ) {
    return {
      reason: "error",
      message: "Google 로그인 인증 정보가 만료되었어요. 다시 시도해 주세요.",
    };
  }

  if (msg.includes("failed to fetch") || msg.includes("networkerror")) {
    return { reason: "error", message: "네트워크 연결을 확인한 뒤 다시 시도해 주세요." };
  }

  return { reason: "error", message: "요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요." };
}

function browserRedirectUrl(pathname: string): string | undefined {
  if (typeof window === "undefined" || !window.location?.origin) return undefined;
  return `${window.location.origin}${pathname}`;
}

async function ensureProfileRow(client: SupabaseClient<Database>, userId: string): Promise<void> {
  try {
    await client.from("profiles").upsert({ id: userId }, { onConflict: "id", ignoreDuplicates: true });
  } catch {
    // Non-fatal: the DB trigger on_auth_user_created handles normal signups
  }
}

const NICKNAME_CACHE_TTL_MS = 15_000;
let warmSessionUser: AuthSessionUser | null | undefined = undefined;
let warmNicknameByUserId = new Map<string, string | null>();

export function createSupabaseAuthClient(client: SupabaseClient<Database>): AuthClient {
  const nicknameCache = new Map<string, { value: string | null; at: number }>();
  const inFlightNickname = new Map<string, Promise<string | null>>();
  return {
    connected: true,

    async signIn(email, password) {
      const emailErr = validateEmail(email);
      if (emailErr) return { ok: false, reason: "invalid", message: emailErr };
      if (!password) return { ok: false, reason: "invalid", message: "비밀번호를 입력해 주세요." };

      const { data, error } = await client.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        return { ok: false, ...mapSupabaseAuthError(error) };
      }

      if (data.user) {
        await ensureProfileRow(client, data.user.id);
      }

      return { ok: true, data: undefined };
    },

    async signUp(email, password) {
      const emailErr = validateEmail(email);
      if (emailErr) return { ok: false, reason: "invalid", message: emailErr };
      const pwErr = validatePassword(password);
      if (pwErr) return { ok: false, reason: "invalid", message: pwErr };

      const emailRedirectTo = browserRedirectUrl("/nickname");
      const { data, error } = await client.auth.signUp({
        email: email.trim(),
        password,
        ...(emailRedirectTo ? { options: { emailRedirectTo } } : {}),
      });

      if (error) {
        return { ok: false, ...mapSupabaseAuthError(error) };
      }

      // Supabase returns an empty identities array when email confirmation is on and email already exists
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        return {
          ok: false,
          reason: "taken",
          message: "이미 가입된 이메일이에요. 로그인해 주세요.",
        };
      }

      const needsEmailConfirm = data.session === null;
      if (data.session?.user) {
        await ensureProfileRow(client, data.session.user.id);
      }

      return { ok: true, data: { needsEmailConfirm } };
    },

    async signInWithGoogle() {
      const redirectTo = browserRedirectUrl("/");
      const { error } = await client.auth.signInWithOAuth({
        provider: "google",
        ...(redirectTo ? { options: { redirectTo } } : {}),
      });
      if (error) {
        return { ok: false, ...mapSupabaseAuthError(error) };
      }
      return { ok: true, data: undefined };
    },

    async signOut() {
      const { error } = await client.auth.signOut();
      if (error) {
        return { ok: false, ...mapSupabaseAuthError(error) };
      }
      nicknameCache.clear();
      inFlightNickname.clear();
      warmSessionUser = null;
      warmNicknameByUserId.clear();
      useStore.getState().resetPersonalStateForGuest();
      return { ok: true, data: undefined };
    },

    async requestPasswordReset(email) {
      const emailErr = validateEmail(email);
      if (emailErr) return { ok: false, reason: "invalid", message: emailErr };

      const redirectTo = browserRedirectUrl("/reset-password");
      const { error } = await client.auth.resetPasswordForEmail(
        email.trim(),
        redirectTo ? { redirectTo } : undefined,
      );
      if (error) {
        return { ok: false, ...mapSupabaseAuthError(error) };
      }
      return { ok: true, data: undefined };
    },

    async updatePassword(newPassword) {
      const pwErr = validatePassword(newPassword);
      if (pwErr) return { ok: false, reason: "invalid", message: pwErr };

      const { error } = await client.auth.updateUser({ password: newPassword });
      if (error) {
        return { ok: false, ...mapSupabaseAuthError(error) };
      }
      return { ok: true, data: undefined };
    },

    async checkNickname(nickname) {
      const nickErr = validateNickname(nickname);
      if (nickErr) return { ok: false, reason: "invalid", message: nickErr };

      const { data: sessionData, error: sessionError } = await client.auth.getSession();
      if (sessionError) {
        return { ok: false, ...mapSupabaseAuthError(sessionError) };
      }
      if (!sessionData.session?.user) {
        return {
          ok: false,
          reason: "invalid",
          message: "로그인이 필요해요. 로그인 후 닉네임을 설정해 주세요.",
        };
      }

      const { data, error } = await client.rpc("check_nickname_available", {
        target_nickname: nickname.trim(),
      });

      if (error) {
        return { ok: false, ...mapSupabaseAuthError(error) };
      }

      return { ok: true, data: { available: Boolean(data) } };
    },

    async setNickname(nickname) {
      const nickErr = validateNickname(nickname);
      if (nickErr) return { ok: false, reason: "invalid", message: nickErr };

      const { data: sessionData, error: sessionError } = await client.auth.getSession();
      if (sessionError) {
        return { ok: false, ...mapSupabaseAuthError(sessionError) };
      }
      const userId = sessionData.session?.user?.id;
      if (!userId) {
        return { ok: false, reason: "invalid", message: "로그인이 필요해요. 다시 로그인해 주세요." };
      }

      const trimmedNick = nickname.trim();
      const { error } = await client
        .from("profiles")
        .upsert({ id: userId, nickname: trimmedNick }, { onConflict: "id" });

      if (error) {
        return { ok: false, ...mapSupabaseAuthError(error) };
      }

      nicknameCache.set(userId, { value: trimmedNick, at: Date.now() });
      warmNicknameByUserId.set(userId, trimmedNick);
      return { ok: true, data: undefined };
    },

    async currentNickname() {
      const { data: sessionData } = await client.auth.getSession();
      const userId = sessionData.session?.user?.id;
      if (!userId) return null;

      const now = Date.now();
      const cached = nicknameCache.get(userId);
      if (cached && cached.value && now - cached.at < NICKNAME_CACHE_TTL_MS) {
        return cached.value;
      }

      const existingInFlight = inFlightNickname.get(userId);
      if (existingInFlight) {
        return existingInFlight;
      }

      const fetchPromise = (async (): Promise<string | null> => {
        try {
          const { data, error } = await client
            .from("profiles")
            .select("nickname")
            .eq("id", userId)
            .maybeSingle();

          if (!error && !data) {
            void ensureProfileRow(client, userId);
            return null;
          }
          if (error || !data) return null;
          const val = data.nickname ?? null;
          nicknameCache.set(userId, { value: val, at: Date.now() });
          warmNicknameByUserId.set(userId, val);
          return val;
        } finally {
          inFlightNickname.delete(userId);
        }
      })();

      inFlightNickname.set(userId, fetchPromise);
      return fetchPromise;
    },

    async getSession() {
      const { data, error } = await client.auth.getSession();
      if (error || !data.session?.user) {
        warmSessionUser = null;
        return null;
      }
      const sessionUser: AuthSessionUser = {
        id: data.session.user.id,
        email: data.session.user.email ?? null,
      };
      warmSessionUser = sessionUser;
      return sessionUser;
    },

    onAuthStateChange(listener) {
      const { data } = client.auth.onAuthStateChange((event, session) => {
        const user = session?.user
          ? { id: session.user.id, email: session.user.email ?? null }
          : null;
        warmSessionUser = user;
        if (!user) {
          nicknameCache.clear();
          warmNicknameByUserId.clear();
        }
        listener(user, event);
      });
      return () => {
        data.subscription.unsubscribe();
      };
    },
  };
}

export const authClient: AuthClient = supabase
  ? createSupabaseAuthClient(supabase)
  : pendingAuth;

function hasRecoveryUrlIndicator(): boolean {
  if (typeof window === "undefined") return false;
  const hash = window.location.hash ?? "";
  const search = window.location.search ?? "";
  return hash.includes("type=recovery") || search.includes("type=recovery");
}

/**
 * React hook that keeps track of the current Supabase auth session, nickname,
 * password recovery state, and provides a clean signOut action.
 */
export function useAuthSession() {
  const [user, setUser] = useState<AuthSessionUser | null>(() => warmSessionUser ?? null);
  const [nickname, setNickname] = useState<string | null>(() =>
    warmSessionUser ? (warmNicknameByUserId.get(warmSessionUser.id) ?? null) : null,
  );
  const [loading, setLoading] = useState<boolean>(
    () => authClient.connected && warmSessionUser === undefined,
  );
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(hasRecoveryUrlIndicator);

  const refresh = useCallback(async () => {
    if (!authClient.connected) {
      setUser(null);
      setNickname(null);
      setLoading(false);
      return;
    }
    const sessionUser = await authClient.getSession();
    setUser(sessionUser);
    if (sessionUser) {
      const nick = await authClient.currentNickname();
      setNickname(nick);
    } else {
      setNickname(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (hasRecoveryUrlIndicator()) {
      setIsPasswordRecovery(true);
    }
    void refresh();
    const unsubscribe = authClient.onAuthStateChange((nextUser, event) => {
      setUser(nextUser);
      if (event === "PASSWORD_RECOVERY") {
        setIsPasswordRecovery(true);
      }
      if (event === "INITIAL_SESSION") {
        setLoading(false);
        return;
      }
      if (nextUser) {
        void authClient.currentNickname().then(setNickname);
      } else {
        setNickname(null);
      }
      setLoading(false);
    });
    return unsubscribe;
  }, [refresh]);

  const signOut = useCallback(async (): Promise<AuthResult> => {
    const res = await authClient.signOut();
    if (res.ok) {
      setUser(null);
      setNickname(null);
      setIsPasswordRecovery(false);
    }
    return res;
  }, []);

  return {
    user,
    nickname,
    loading,
    isPasswordRecovery,
    refresh,
    signOut,
  };
}
