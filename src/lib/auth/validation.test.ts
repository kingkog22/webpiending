import { describe, expect, test } from "vitest";
import { validateEmail, validateNickname, validatePassword, validatePasswordConfirm } from "./validation";
import { authClient } from "./client";

describe("account input rules", () => {
  test("email format", () => {
    expect(validateEmail("a@b.co")).toBeNull();
    expect(validateEmail("abc")).not.toBeNull();
  });
  test("password needs 8+ chars with letters and digits", () => {
    expect(validatePassword("abc12345")).toBeNull();
    expect(validatePassword("abc123")).not.toBeNull();
    expect(validatePassword("abcdefgh")).not.toBeNull();
  });
  test("password confirm must match", () => {
    expect(validatePasswordConfirm("abc12345", "abc12345")).toBeNull();
    expect(validatePasswordConfirm("abc12345", "abc12346")).not.toBeNull();
  });
  test("nickname 2-12 chars, Korean/English/digits/_", () => {
    expect(validateNickname("클로버_01")).toBeNull();
    expect(validateNickname("a")).not.toBeNull();
    expect(validateNickname("클로버!")).not.toBeNull();
  });
  test("unconnected backend never fakes success or nickname availability", async () => {
    expect((await authClient.signIn("a@b.co", "abc12345")).ok).toBe(false);
    expect((await authClient.signUp("a@b.co", "abc12345")).ok).toBe(false);
    expect((await authClient.checkNickname("클로버")).ok).toBe(false);
  });
});
