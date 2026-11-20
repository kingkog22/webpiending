import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { validateNickname } from "./auth/validation";

const schemaPath = path.resolve(__dirname, "../../supabase/schema.sql");
const schemaSql = fs.readFileSync(schemaPath, "utf-8");
const executableSql = schemaSql.replace(/--.*$/gm, "");

describe("Step 2, Step 5 & Step 6: supabase/schema.sql security & schema verification", () => {
  it("defines public.profiles, public.diaries, and public.user_rooms tables with no destructive SQL", () => {
    expect(executableSql).toMatch(/CREATE TABLE IF NOT EXISTS public\.profiles/i);
    expect(executableSql).toMatch(/id uuid PRIMARY KEY REFERENCES auth\.users\(id\) ON DELETE CASCADE/i);
    expect(executableSql).toMatch(/nickname text CONSTRAINT profiles_nickname_key UNIQUE/i);

    expect(executableSql).toMatch(/CREATE TABLE IF NOT EXISTS public\.diaries/i);
    expect(executableSql).toMatch(/CONSTRAINT diaries_user_id_date_key UNIQUE \(user_id, date\)/i);

    expect(executableSql).toMatch(/CREATE TABLE IF NOT EXISTS public\.user_rooms/i);
    expect(executableSql).toMatch(/theme text NOT NULL DEFAULT 'basic'/i);
    expect(executableSql).toMatch(/owned_themes text\[\] NOT NULL/i);
    expect(executableSql).toMatch(/owned_furniture text\[\] NOT NULL/i);
    expect(executableSql).toMatch(/placements jsonb NOT NULL/i);

    // Ensure no destructive table/data commands exist in executable SQL
    expect(executableSql).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(executableSql).not.toMatch(/\bTRUNCATE\b/i);
    expect(executableSql).not.toMatch(/\bDELETE\s+FROM\b/i);

    // Ensure shared_rooms is still untouched
    expect(executableSql).not.toMatch(/CREATE TABLE.*shared_rooms/i);
  });

  it("enforces RLS on public.profiles so other users' profiles are not exposed", () => {
    expect(schemaSql).toMatch(/ALTER TABLE public\.profiles ENABLE ROW LEVEL SECURITY/i);
    expect(schemaSql).toMatch(/ALTER TABLE public\.profiles FORCE ROW LEVEL SECURITY/i);
    expect(schemaSql).toMatch(/REVOKE ALL ON TABLE public\.profiles FROM PUBLIC, anon/i);
    expect(schemaSql).toMatch(/CREATE POLICY "profiles_select_own"[\s\S]*?USING \(auth\.uid\(\) = id\)/i);
    expect(schemaSql).toMatch(/CREATE POLICY "profiles_update_own"[\s\S]*?USING \(auth\.uid\(\) = id\)/i);
  });

  it("enforces owner-only CRUD RLS policies and updated_at trigger on public.diaries", () => {
    expect(schemaSql).toMatch(/ALTER TABLE public\.diaries ENABLE ROW LEVEL SECURITY/i);
    expect(schemaSql).toMatch(/ALTER TABLE public\.diaries FORCE ROW LEVEL SECURITY/i);
    expect(schemaSql).toMatch(/REVOKE ALL ON TABLE public\.diaries FROM PUBLIC, anon/i);
    expect(schemaSql).toMatch(/GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.diaries TO authenticated/i);

    expect(schemaSql).toMatch(/CREATE POLICY "diaries_select_own"[\s\S]*?FOR SELECT[\s\S]*?USING \(auth\.uid\(\) = user_id\)/i);
    expect(schemaSql).toMatch(/CREATE POLICY "diaries_insert_own"[\s\S]*?FOR INSERT[\s\S]*?WITH CHECK \(auth\.uid\(\) = user_id\)/i);
    expect(schemaSql).toMatch(/CREATE POLICY "diaries_update_own"[\s\S]*?FOR UPDATE[\s\S]*?USING \(auth\.uid\(\) = user_id\)[\s\S]*?WITH CHECK \(auth\.uid\(\) = user_id\)/i);
    expect(schemaSql).toMatch(/CREATE POLICY "diaries_delete_own"[\s\S]*?FOR DELETE[\s\S]*?USING \(auth\.uid\(\) = user_id\)/i);

    expect(schemaSql).toMatch(/CREATE TRIGGER trg_diaries_updated_at[\s\S]*?BEFORE UPDATE ON public\.diaries/i);
  });

  it("enforces owner-only RLS policies, updated_at trigger, and auto-init on public.user_rooms", () => {
    expect(schemaSql).toMatch(/ALTER TABLE public\.user_rooms ENABLE ROW LEVEL SECURITY/i);
    expect(schemaSql).toMatch(/ALTER TABLE public\.user_rooms FORCE ROW LEVEL SECURITY/i);
    expect(schemaSql).toMatch(/REVOKE ALL ON TABLE public\.user_rooms FROM PUBLIC, anon/i);
    expect(schemaSql).toMatch(/GRANT SELECT, INSERT, UPDATE ON TABLE public\.user_rooms TO authenticated/i);

    expect(schemaSql).toMatch(/CREATE POLICY "user_rooms_select_own"[\s\S]*?FOR SELECT[\s\S]*?USING \(auth\.uid\(\) = user_id\)/i);
    expect(schemaSql).toMatch(/CREATE POLICY "user_rooms_insert_own"[\s\S]*?FOR INSERT[\s\S]*?WITH CHECK \(auth\.uid\(\) = user_id\)/i);
    expect(schemaSql).toMatch(/CREATE POLICY "user_rooms_update_own"[\s\S]*?FOR UPDATE[\s\S]*?USING \(auth\.uid\(\) = user_id\)[\s\S]*?WITH CHECK \(auth\.uid\(\) = user_id\)/i);

    expect(schemaSql).toMatch(/CREATE TRIGGER trg_user_rooms_updated_at[\s\S]*?BEFORE UPDATE ON public\.user_rooms/i);
    expect(schemaSql).toMatch(/INSERT INTO public\.user_rooms \(user_id\)/i);
    expect(schemaSql).toMatch(/NOTIFY pgrst, 'reload schema'/i);
  });

  it("does not lock nickname updates permanently (deferred policy)", () => {
    expect(schemaSql).not.toMatch(/OLD\.nickname IS NOT NULL/i);
  });

  it("secures SECURITY DEFINER functions with explicit owner, search_path, auth check, and least-privilege EXECUTE grants", () => {
    expect(schemaSql).toMatch(
      /FUNCTION public\.handle_new_user\(\)[\s\S]*?SECURITY DEFINER[\s\S]*?SET search_path = public, pg_temp/i,
    );
    expect(schemaSql).toMatch(/ALTER FUNCTION public\.handle_new_user\(\) OWNER TO postgres/i);
    expect(schemaSql).toMatch(/REVOKE ALL ON FUNCTION public\.handle_new_user\(\) FROM PUBLIC, anon, authenticated/i);
    expect(schemaSql).toMatch(/CREATE TRIGGER on_auth_user_created[\s\S]*?AFTER INSERT ON auth\.users/i);

    expect(schemaSql).toMatch(
      /FUNCTION public\.check_nickname_available\(target_nickname text\)[\s\S]*?RETURNS boolean[\s\S]*?SECURITY DEFINER[\s\S]*?SET search_path = public, pg_temp/i,
    );
    expect(schemaSql).toMatch(/v_uid := auth\.uid\(\);[\s\S]*?IF v_uid IS NULL THEN[\s\S]*?RAISE EXCEPTION/i);
    expect(schemaSql).toMatch(/ALTER FUNCTION public\.check_nickname_available\(text\) OWNER TO postgres/i);
    expect(schemaSql).toMatch(/REVOKE ALL ON FUNCTION public\.check_nickname_available\(text\) FROM PUBLIC, anon/i);
    expect(schemaSql).toMatch(/GRANT EXECUTE ON FUNCTION public\.check_nickname_available\(text\) TO authenticated/i);
  });

  it("matches frontend nickname validation rules (2-12 chars, Korean/English/digits/underscore)", () => {
    expect(validateNickname("우재_12")).toBeNull();
    expect(validateNickname("가")).not.toBeNull();
    expect(validateNickname("공백 포함")).not.toBeNull();
    expect(schemaSql).toMatch(/char_length\(nickname\) BETWEEN 2 AND 12/);
    expect(schemaSql).toMatch(/\^\[가-힣A-Za-z0-9_\]\+\$/);
  });
});
