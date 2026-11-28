import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { validateNickname } from "./auth/validation";

const schemaPath = path.resolve(__dirname, "../../supabase/schema.sql");
const schemaSql = fs.readFileSync(schemaPath, "utf-8");
const executableSql = schemaSql.replace(/--.*$/gm, "");

describe("Step 2, Step 5, Step 6 & Step 7: supabase/schema.sql security & schema verification", () => {
  it("defines profiles, diaries, user_rooms, and shared_room* tables with no destructive SQL", () => {
    expect(executableSql).toMatch(/CREATE TABLE IF NOT EXISTS public\.profiles/i);
    expect(executableSql).toMatch(/CREATE TABLE IF NOT EXISTS public\.diaries/i);
    expect(executableSql).toMatch(/CREATE TABLE IF NOT EXISTS public\.user_rooms/i);
    expect(executableSql).toMatch(/CREATE TABLE IF NOT EXISTS public\.shared_rooms/i);
    expect(executableSql).toMatch(/CREATE TABLE IF NOT EXISTS public\.shared_room_members/i);
    expect(executableSql).toMatch(/CREATE TABLE IF NOT EXISTS public\.shared_room_diaries/i);
    expect(executableSql).toMatch(/CREATE TABLE IF NOT EXISTS public\.shared_room_comments/i);
    expect(executableSql).toMatch(/CREATE TABLE IF NOT EXISTS public\.shared_room_messages/i);

    // Ensure no destructive table/data commands exist in executable SQL
    expect(executableSql).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(executableSql).not.toMatch(/\bTRUNCATE\b/i);
    expect(executableSql).not.toMatch(/\bDELETE\s+FROM\b/i);
  });

  it("enforces RLS on public.profiles so other users' profiles are not exposed", () => {
    expect(schemaSql).toMatch(/ALTER TABLE public\.profiles ENABLE ROW LEVEL SECURITY/i);
    expect(schemaSql).toMatch(/ALTER TABLE public\.profiles FORCE ROW LEVEL SECURITY/i);
    expect(schemaSql).toMatch(/REVOKE ALL ON TABLE public\.profiles FROM PUBLIC, anon/i);
    expect(schemaSql).toMatch(/CREATE POLICY "profiles_select_own"[\s\S]*?USING \(auth\.uid\(\) = id\)/i);
    expect(schemaSql).toMatch(/CREATE POLICY "profiles_update_own"[\s\S]*?USING \(auth\.uid\(\) = id\)/i);
  });

  it("enforces owner-only CRUD RLS policies, RPC-only INSERT, KST today write guard, multi-entry index, and atomic reward RPC on public.diaries", () => {
    expect(schemaSql).toMatch(/ALTER TABLE public\.diaries ENABLE ROW LEVEL SECURITY/i);
    expect(schemaSql).toMatch(/ALTER TABLE public\.diaries FORCE ROW LEVEL SECURITY/i);
    expect(schemaSql).toMatch(/REVOKE ALL ON TABLE public\.diaries FROM PUBLIC, anon/i);
    expect(schemaSql).toMatch(/REVOKE INSERT ON TABLE public\.diaries FROM authenticated/i);
    expect(schemaSql).toMatch(/GRANT SELECT, UPDATE, DELETE ON TABLE public\.diaries TO authenticated/i);

    // Legacy 1-per-day constraint is dropped non-destructively and latest-first composite index is created
    expect(schemaSql).toMatch(/ALTER TABLE public\.diaries\s+DROP CONSTRAINT IF EXISTS diaries_user_id_date_key/i);
    expect(schemaSql).toMatch(/CREATE INDEX IF NOT EXISTS idx_diaries_user_id_date_created\s+ON public\.diaries \(user_id, date DESC, created_at DESC\)/i);

    expect(schemaSql).toMatch(/CREATE POLICY "diaries_select_own"[\s\S]*?FOR SELECT[\s\S]*?USING \(auth\.uid\(\) = user_id\)/i);
    expect(schemaSql).toMatch(/CREATE POLICY "diaries_insert_own"[\s\S]*?FOR INSERT[\s\S]*?WITH CHECK \([\s\S]*?auth\.uid\(\) = user_id[\s\S]*?timezone\('Asia\/Seoul', now\(\)\)[\s\S]*?webpiending\.allow_diary_insert[\s\S]*?\)/i);
    expect(schemaSql).toMatch(/CREATE POLICY "diaries_update_own"[\s\S]*?FOR UPDATE[\s\S]*?USING \([\s\S]*?auth\.uid\(\) = user_id[\s\S]*?timezone\('Asia\/Seoul', now\(\)\)[\s\S]*?\)[\s\S]*?WITH CHECK \([\s\S]*?auth\.uid\(\) = user_id[\s\S]*?timezone\('Asia\/Seoul', now\(\)\)[\s\S]*?\)/i);
    expect(schemaSql).toMatch(/CREATE POLICY "diaries_delete_own"[\s\S]*?FOR DELETE[\s\S]*?USING \([\s\S]*?auth\.uid\(\) = user_id[\s\S]*?timezone\('Asia\/Seoul', now\(\)\)[\s\S]*?\)/i);

    // Atomic personal diary creation + FOR UPDATE row-locked reward RPC + 3-valued-logic-safe keyword validation
    expect(schemaSql).toMatch(/FUNCTION public\.create_personal_diary\([\s\S]*?RETURNS jsonb[\s\S]*?SECURITY DEFINER[\s\S]*?FOR UPDATE/i);
    expect(schemaSql).toMatch(/\(v_rep_kw = ANY\(p_keywords\)\) IS NOT TRUE/i);
  });

  it("enforces owner-only RLS policies, updated_at trigger, and auto-init on public.user_rooms", () => {
    expect(schemaSql).toMatch(/ALTER TABLE public\.user_rooms ENABLE ROW LEVEL SECURITY/i);
    expect(schemaSql).toMatch(/ALTER TABLE public\.user_rooms FORCE ROW LEVEL SECURITY/i);
    expect(schemaSql).toMatch(/REVOKE ALL ON TABLE public\.user_rooms FROM PUBLIC, anon/i);
    expect(schemaSql).toMatch(/CREATE POLICY "user_rooms_select_own"[\s\S]*?FOR SELECT[\s\S]*?USING \(auth\.uid\(\) = user_id\)/i);
    expect(schemaSql).toMatch(/INSERT INTO public\.user_rooms \(user_id\)/i);
    expect(schemaSql).toMatch(/redeemed_coupons\s+text\[\]/i);
    expect(schemaSql).toMatch(/FUNCTION public\.redeem_coupon\(p_code text\)[\s\S]*?RETURNS jsonb[\s\S]*?SECURITY DEFINER[\s\S]*?FOR UPDATE/i);
  });

  it("enforces member-only RLS on shared_rooms, shared_room_members, diaries, comments, and messages", () => {
    expect(schemaSql).toMatch(/ALTER TABLE public\.shared_rooms ENABLE ROW LEVEL SECURITY/i);
    expect(schemaSql).toMatch(/ALTER TABLE public\.shared_room_members ENABLE ROW LEVEL SECURITY/i);
    expect(schemaSql).toMatch(/ALTER TABLE public\.shared_room_diaries ENABLE ROW LEVEL SECURITY/i);
    expect(schemaSql).toMatch(/ALTER TABLE public\.shared_room_comments ENABLE ROW LEVEL SECURITY/i);
    expect(schemaSql).toMatch(/ALTER TABLE public\.shared_room_messages ENABLE ROW LEVEL SECURITY/i);

    expect(schemaSql).toMatch(/CREATE POLICY "shared_rooms_select_member"[\s\S]*?USING \(host_id = auth\.uid\(\) OR public\.is_shared_room_member\(id\)\)/i);
    expect(schemaSql).toMatch(/CREATE POLICY "shared_room_diaries_select_member"[\s\S]*?USING \(public\.is_shared_room_member\(room_id\)\)/i);
    expect(schemaSql).toMatch(/CREATE POLICY "shared_room_comments_select_member"[\s\S]*?USING \(public\.is_shared_room_member\(room_id\)\)/i);
    expect(schemaSql).toMatch(/CREATE POLICY "shared_room_messages_select_member"[\s\S]*?USING \(public\.is_shared_room_member\(room_id\) OR public\.is_shared_room_host\(room_id\)\)/i);
    expect(schemaSql).toMatch(/ALTER PUBLICATION supabase_realtime ADD TABLE public\.shared_room_messages/i);
  });

  it("secures join_shared_room_by_code and helper SECURITY DEFINER functions with search_path, owner, and authenticated-only grants", () => {
    expect(schemaSql).toMatch(
      /FUNCTION public\.join_shared_room_by_code\(invite_code text\)[\s\S]*?RETURNS uuid[\s\S]*?SECURITY DEFINER[\s\S]*?SET search_path = public, pg_temp/i,
    );
    expect(schemaSql).toMatch(/ALTER FUNCTION public\.join_shared_room_by_code\(text\) OWNER TO postgres/i);
    expect(schemaSql).toMatch(/REVOKE ALL ON FUNCTION public\.join_shared_room_by_code\(text\) FROM PUBLIC, anon/i);
    expect(schemaSql).toMatch(/GRANT EXECUTE ON FUNCTION public\.join_shared_room_by_code\(text\) TO authenticated/i);

    expect(schemaSql).toMatch(/ALTER FUNCTION public\.is_shared_room_member\(uuid\) OWNER TO postgres/i);
    expect(schemaSql).toMatch(/REVOKE ALL ON FUNCTION public\.is_shared_room_member\(uuid\) FROM PUBLIC, anon/i);
    expect(schemaSql).toMatch(/NOTIFY pgrst, 'reload schema'/i);
  });

  it("matches frontend nickname validation rules (2-12 chars, Korean/English/digits/underscore)", () => {
    expect(validateNickname("우재_12")).toBeNull();
    expect(validateNickname("가")).not.toBeNull();
    expect(validateNickname("공백 포함")).not.toBeNull();
    expect(schemaSql).toMatch(/char_length\(nickname\) BETWEEN 2 AND 12/);
    expect(schemaSql).toMatch(/\^\[가-힣A-Za-z0-9_\]\+\$/);
  });
});
