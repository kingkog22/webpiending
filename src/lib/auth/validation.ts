/** Pure input rules for the account screens — shared by UI now and server checks later. */
export const PASSWORD_MIN = 8;
export const NICKNAME_MIN = 2;
export const NICKNAME_MAX = 12;

export function validateEmail(email: string): string | null {
  const v = email.trim();
  if (!v) return "이메일을 입력해 주세요.";
  if (v.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return "올바른 이메일 형식이 아니에요.";
  return null;
}

export function validatePassword(pw: string): string | null {
  if (!pw) return "비밀번호를 입력해 주세요.";
  if (pw.length < PASSWORD_MIN) return `비밀번호는 ${PASSWORD_MIN}자 이상이어야 해요.`;
  if (pw.length > 72) return "비밀번호는 72자 이하여야 해요.";
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return "영문과 숫자를 함께 사용해 주세요.";
  return null;
}

export function validatePasswordConfirm(pw: string, confirm: string): string | null {
  if (!confirm) return "비밀번호를 한 번 더 입력해 주세요.";
  return pw === confirm ? null : "비밀번호가 서로 달라요.";
}

/** Korean, English letters, digits, underscore; 2–12 chars. */
export function validateNickname(name: string): string | null {
  const v = name.trim();
  if (!v) return "닉네임을 입력해 주세요.";
  if (v.length < NICKNAME_MIN || v.length > NICKNAME_MAX) return `닉네임은 ${NICKNAME_MIN}~${NICKNAME_MAX}자로 정해 주세요.`;
  if (!/^[가-힣A-Za-z0-9_]+$/.test(v)) return "한글, 영문, 숫자, 밑줄(_)만 사용할 수 있어요.";
  return null;
}
