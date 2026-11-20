-- =============================================================================
-- Webpiending Backend Schema — Step 2 & Step 5: Member Profiles & Emotion Diaries
-- =============================================================================
-- Scope of this migration:
--   1. public.profiles table (1:1 with auth.users, unique nickname per member)
--   2. Row Level Security (RLS) protecting other users' profile data from exposure
--   3. Safe SECURITY DEFINER trigger to auto-create a profile upon signup
--   4. Safe SECURITY DEFINER RPC function for nickname availability checks
--   5. public.diaries table (personal emotion diaries, 1 per user per KST date)
--   6. Row Level Security (RLS) and updated_at trigger for public.diaries
--
-- Idempotency & Data Safety:
--   - Safe to re-run multiple times without errors (IF NOT EXISTS / CREATE OR REPLACE / DROP IF EXISTS).
--   - Contains NO destructive commands (no DROP TABLE, TRUNCATE, or DELETE).
--
-- Concurrency & Race Condition Note:
--   - check_nickname_available() provides a read pre-check for the UI.
--   - Concurrent requests between check and save are atomically guarded by the
--     UNIQUE constraint (profiles_nickname_key) on public.profiles.nickname
--     (PostgreSQL error code 23505 unique_violation).
--   - Personal diaries enforce UNIQUE (user_id, date) via diaries_user_id_date_key
--     so each user can write at most one diary per KST date (YYYY-MM-DD).
-- =============================================================================

-- 1. Member Profiles Table
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  nickname text CONSTRAINT profiles_nickname_key UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profiles_nickname_format_check CHECK (
    nickname IS NULL OR (
      nickname = btrim(nickname)
      AND char_length(nickname) BETWEEN 2 AND 12
      AND nickname ~ '^[가-힣A-Za-z0-9_]+$'
    )
  )
);

COMMENT ON TABLE public.profiles IS 'Webpiending member profile linked 1:1 with auth.users.';
COMMENT ON COLUMN public.profiles.id IS 'References auth.users.id (UUID).';
COMMENT ON COLUMN public.profiles.nickname IS 'Unique member nickname (2-12 chars, Korean/English/digits/underscore). Null until set. Authoritative concurrency guard via UNIQUE constraint.';

-- 2. Automatic updated_at Timestamp Trigger for public.profiles
CREATE OR REPLACE FUNCTION public.set_profiles_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.set_profiles_updated_at() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.set_profiles_updated_at() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_profiles_updated_at() TO authenticated;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_profiles_updated_at();

-- 3. Row Level Security (RLS) for public.profiles — Prevent exposing other users' profiles
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON TABLE public.profiles TO authenticated;

DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
CREATE POLICY "profiles_insert_own"
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- 4. Auto-create Profile Row on New User Signup (Trigger on auth.users)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.profiles (id)
  VALUES (NEW.id)
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.handle_new_user() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- 5. Safe Nickname Availability RPC Function
CREATE OR REPLACE FUNCTION public.check_nickname_available(target_nickname text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_trimmed text;
BEGIN
  -- 1) Explicit in-function authentication check (defense-in-depth)
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to check nickname availability.'
      USING ERRCODE = '42501';
  END IF;

  -- 2) Null / format check
  IF target_nickname IS NULL THEN
    RETURN false;
  END IF;

  v_trimmed := btrim(target_nickname);

  IF char_length(v_trimmed) < 2 OR char_length(v_trimmed) > 12 THEN
    RETURN false;
  END IF;

  IF v_trimmed !~ '^[가-힣A-Za-z0-9_]+$' THEN
    RETURN false;
  END IF;

  -- 3) Check uniqueness excluding the current authenticated user
  RETURN NOT EXISTS (
    SELECT 1
    FROM public.profiles AS p
    WHERE p.nickname = v_trimmed
      AND p.id <> v_uid
  );
END;
$$;

ALTER FUNCTION public.check_nickname_available(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.check_nickname_available(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_nickname_available(text) TO authenticated;

-- =============================================================================
-- 6. Personal Emotion Diaries Table (public.diaries) — Step 5
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.diaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  date text NOT NULL,
  score smallint NOT NULL,
  text text NOT NULL,
  emotion text NOT NULL,
  keywords text[] NOT NULL DEFAULT '{}',
  selected_keywords text[] NOT NULL DEFAULT '{}',
  summary text NOT NULL DEFAULT '',
  analysis_source text NOT NULL DEFAULT 'sample',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT diaries_user_id_date_key UNIQUE (user_id, date),
  CONSTRAINT diaries_date_format_check CHECK (date ~ '^\d{4}-\d{2}-\d{2}$'),
  CONSTRAINT diaries_score_range_check CHECK (score BETWEEN 1 AND 10),
  CONSTRAINT diaries_text_not_empty_check CHECK (char_length(btrim(text)) > 0),
  CONSTRAINT diaries_emotion_valid_check CHECK (
    emotion IN ('joy', 'calm', 'excited', 'sad', 'angry', 'tired')
  ),
  CONSTRAINT diaries_analysis_source_check CHECK (
    analysis_source IN ('sample', 'ai')
  )
);

CREATE INDEX IF NOT EXISTS idx_diaries_user_id_date
  ON public.diaries (user_id, date DESC);

COMMENT ON TABLE public.diaries IS 'Personal emotion diaries (1 diary per user per KST date YYYY-MM-DD).';
COMMENT ON COLUMN public.diaries.date IS 'Diary date in KST (YYYY-MM-DD). Unique per user_id.';

-- 7. Automatic updated_at Timestamp Trigger for public.diaries
CREATE OR REPLACE FUNCTION public.set_diaries_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.set_diaries_updated_at() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.set_diaries_updated_at() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_diaries_updated_at() TO authenticated;

DROP TRIGGER IF EXISTS trg_diaries_updated_at ON public.diaries;
CREATE TRIGGER trg_diaries_updated_at
  BEFORE UPDATE ON public.diaries
  FOR EACH ROW
  EXECUTE FUNCTION public.set_diaries_updated_at();

-- 8. Row Level Security (RLS) for public.diaries — Owner-only CRUD
ALTER TABLE public.diaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diaries FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.diaries FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.diaries TO authenticated;

DROP POLICY IF EXISTS "diaries_select_own" ON public.diaries;
CREATE POLICY "diaries_select_own"
  ON public.diaries
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "diaries_insert_own" ON public.diaries;
CREATE POLICY "diaries_insert_own"
  ON public.diaries
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "diaries_update_own" ON public.diaries;
CREATE POLICY "diaries_update_own"
  ON public.diaries
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "diaries_delete_own" ON public.diaries;
CREATE POLICY "diaries_delete_own"
  ON public.diaries
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- 9. Reload PostgREST schema cache immediately
NOTIFY pgrst, 'reload schema';
