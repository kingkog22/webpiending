/**
 * Account backend boundary. Screens call only `authClient`; swap `activeAuth`
 * for a real implementation (email + Google OAuth, nickname table with UNIQUE)
 * without touching UI. Passwords are never stored by this layer.
 */
export type AuthResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; reason: "not_connected" | "invalid" | "taken" | "error"; message: string };

export interface AuthClient {
  readonly connected: boolean;
  signIn(email: string, password: string): Promise<AuthResult>;
  signUp(email: string, password: string): Promise<AuthResult<{ needsEmailConfirm: boolean }>>;
  signInWithGoogle(): Promise<AuthResult>;
  requestPasswordReset(email: string): Promise<AuthResult>;
  /** true = available. Must come from the real DB, never guessed. */
  checkNickname(nickname: string): Promise<AuthResult<{ available: boolean }>>;
  setNickname(nickname: string): Promise<AuthResult>;
  /** null until a session exists; used to skip the nickname screen once set. */
  currentNickname(): Promise<string | null>;
}

export const NOT_CONNECTED_MESSAGE = "회원 기능은 아직 연결 준비 중이에요. 지금은 로그인 없이 웹피엔딩을 이용할 수 있어요.";
const notConnected = async () => ({ ok: false as const, reason: "not_connected" as const, message: NOT_CONNECTED_MESSAGE });

/** Placeholder until the backend is connected: every call honestly reports "not connected". */
const pendingAuth: AuthClient = {
  connected: false,
  signIn: notConnected,
  signUp: notConnected,
  signInWithGoogle: notConnected,
  requestPasswordReset: notConnected,
  checkNickname: notConnected,
  setNickname: notConnected,
  currentNickname: async () => null,
};

export const authClient: AuthClient = pendingAuth;
