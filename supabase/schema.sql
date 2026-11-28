-- =============================================================================
-- Webpiending Backend Schema — Step 2, Step 5, Step 6 & Step 7:
--   Member Profiles, Emotion Diaries, Personal Room/Rewards, and Shared Rooms
-- =============================================================================
-- Scope of this migration:
--   1. public.profiles table (1:1 with auth.users, unique nickname per member)
--   2. Row Level Security (RLS) protecting other users' profile data from exposure
--   3. Safe SECURITY DEFINER trigger to auto-create profile & user_room upon signup
--   4. Safe SECURITY DEFINER RPC function for nickname availability checks
--   5. public.diaries table (personal emotion diaries, multiple entries per user per KST date)
--   6. Row Level Security (RLS), KST today write guard, and atomic reward RPC for public.diaries
--   7. public.user_rooms table (personal room theme, furniture placements,
--      streak, clovers, tickets, attendance, character look, and reward ledgers)
--   8. Row Level Security (RLS) and updated_at trigger for public.user_rooms
--   9. public.shared_rooms, public.shared_room_members, public.shared_room_diaries,
--      public.shared_room_comments, public.shared_room_messages tables
--  10. Member-only RLS policies and SECURITY DEFINER invite-code join RPC
--      (public.join_shared_room_by_code) preventing full room list exposure
--
-- Idempotency & Data Safety:
--   - Safe to re-run multiple times without errors (IF NOT EXISTS / CREATE OR REPLACE / DROP IF EXISTS).
--   - Contains NO destructive commands (no DROP TABLE, TRUNCATE, or DELETE).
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

-- 4. Safe Nickname Availability RPC Function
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
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to check nickname availability.'
      USING ERRCODE = '42501';
  END IF;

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
-- 5. Personal Emotion Diaries Table (public.diaries) — Step 5 (Multi-entry per day)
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

-- Drop legacy 1-diary-per-day constraint non-destructively (existing diary rows are 100% preserved)
ALTER TABLE public.diaries
  DROP CONSTRAINT IF EXISTS diaries_user_id_date_key;

DROP INDEX IF EXISTS public.idx_diaries_user_id_date;
CREATE INDEX IF NOT EXISTS idx_diaries_user_id_date_created
  ON public.diaries (user_id, date DESC, created_at DESC);

COMMENT ON TABLE public.diaries IS 'Personal emotion diaries (multiple independent diaries per user per KST date YYYY-MM-DD, ordered by created_at DESC).';
COMMENT ON COLUMN public.diaries.date IS 'Diary date in KST (YYYY-MM-DD). Only KST today can be created, updated, or deleted.';

-- 6. Automatic updated_at & Server Write Integrity Trigger for public.diaries
-- Enforces:
--   - Direct INSERT is blocked unless authorized via create_personal_diary RPC
--   - Only KST today diaries can be inserted or updated
--   - created_at is always server-generated on INSERT and preserved on UPDATE
--   - user_id and date are immutable on UPDATE
--   - 3-valued-logic-safe validation for 1 representative keyword against extracted keywords
--     on INSERT and whenever selected_keywords OR keywords changes on UPDATE
CREATE OR REPLACE FUNCTION public.set_diaries_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_kst_today text;
  v_rep_kw text;
BEGIN
  v_kst_today := to_char(timezone('Asia/Seoul', now()), 'YYYY-MM-DD');

  IF TG_OP = 'INSERT' THEN
    IF coalesce(current_setting('webpiending.allow_diary_insert', true), '') <> 'on' THEN
      RAISE EXCEPTION 'Direct INSERT into public.diaries is not allowed; use public.create_personal_diary RPC.'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.date IS NULL OR NEW.date IS DISTINCT FROM v_kst_today THEN
      RAISE EXCEPTION 'Only today''s diary (KST) can be created.'
        USING ERRCODE = '22023';
    END IF;

    IF NEW.selected_keywords IS NULL
       OR NEW.keywords IS NULL
       OR cardinality(NEW.selected_keywords) < 1
       OR cardinality(NEW.selected_keywords) > 3
       OR cardinality(NEW.keywords) < 1
       OR array_position(NEW.selected_keywords, NULL) IS NOT NULL
       OR array_position(NEW.keywords, NULL) IS NOT NULL THEN
      RAISE EXCEPTION 'Between 1 and 3 keywords from extracted keywords must be selected.'
        USING ERRCODE = '23514';
    END IF;

    v_rep_kw := btrim(coalesce(NEW.selected_keywords[1], ''));
    IF char_length(v_rep_kw) = 0
       OR (v_rep_kw = ANY(NEW.keywords)) IS NOT TRUE
       OR (NEW.selected_keywords <@ NEW.keywords) IS NOT TRUE THEN
      RAISE EXCEPTION 'Between 1 and 3 keywords from extracted keywords must be selected.'
        USING ERRCODE = '23514';
    END IF;

    NEW.created_at := now();
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.date IS NULL OR OLD.date IS DISTINCT FROM v_kst_today THEN
      RAISE EXCEPTION 'Past diaries cannot be modified.'
        USING ERRCODE = '22023';
    END IF;

    IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.date IS DISTINCT FROM OLD.date THEN
      RAISE EXCEPTION 'Diary author and date cannot be changed.'
        USING ERRCODE = '22023';
    END IF;

    IF NEW.selected_keywords IS DISTINCT FROM OLD.selected_keywords
       OR NEW.keywords IS DISTINCT FROM OLD.keywords THEN
      IF NEW.selected_keywords IS NULL
         OR NEW.keywords IS NULL
         OR cardinality(NEW.selected_keywords) < 1
         OR cardinality(NEW.selected_keywords) > 3
         OR cardinality(NEW.keywords) < 1
         OR array_position(NEW.selected_keywords, NULL) IS NOT NULL
         OR array_position(NEW.keywords, NULL) IS NOT NULL THEN
        RAISE EXCEPTION 'Between 1 and 3 keywords from extracted keywords must be selected.'
          USING ERRCODE = '23514';
      END IF;

      v_rep_kw := btrim(coalesce(NEW.selected_keywords[1], ''));
      IF char_length(v_rep_kw) = 0
         OR (v_rep_kw = ANY(NEW.keywords)) IS NOT TRUE
         OR (NEW.selected_keywords <@ NEW.keywords) IS NOT TRUE THEN
        RAISE EXCEPTION 'Between 1 and 3 keywords from extracted keywords must be selected.'
          USING ERRCODE = '23514';
      END IF;
    END IF;

    -- Preserve original creation timestamp on edit
    NEW.created_at := OLD.created_at;
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.set_diaries_updated_at() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.set_diaries_updated_at() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_diaries_updated_at() TO authenticated;

DROP TRIGGER IF EXISTS trg_diaries_updated_at ON public.diaries;
CREATE TRIGGER trg_diaries_updated_at
  BEFORE INSERT OR UPDATE ON public.diaries
  FOR EACH ROW
  EXECUTE FUNCTION public.set_diaries_updated_at();

-- 7. Row Level Security (RLS) for public.diaries — Owner-only, RPC-only INSERT & KST Today Write Guard
ALTER TABLE public.diaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diaries FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.diaries FROM PUBLIC, anon;
REVOKE INSERT ON TABLE public.diaries FROM authenticated;
GRANT SELECT, UPDATE, DELETE ON TABLE public.diaries TO authenticated;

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
  WITH CHECK (
    auth.uid() = user_id
    AND date = to_char(timezone('Asia/Seoul', now()), 'YYYY-MM-DD')
    AND coalesce(current_setting('webpiending.allow_diary_insert', true), '') = 'on'
  );

DROP POLICY IF EXISTS "diaries_update_own" ON public.diaries;
CREATE POLICY "diaries_update_own"
  ON public.diaries
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = user_id
    AND date = to_char(timezone('Asia/Seoul', now()), 'YYYY-MM-DD')
  )
  WITH CHECK (
    auth.uid() = user_id
    AND date = to_char(timezone('Asia/Seoul', now()), 'YYYY-MM-DD')
  );

DROP POLICY IF EXISTS "diaries_delete_own" ON public.diaries;
CREATE POLICY "diaries_delete_own"
  ON public.diaries
  FOR DELETE
  TO authenticated
  USING (
    auth.uid() = user_id
    AND date = to_char(timezone('Asia/Seoul', now()), 'YYYY-MM-DD')
  );

-- =============================================================================
-- 8. Personal Room · Theme · Furniture Placements · Streak · Rewards (public.user_rooms) — Step 6
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.user_rooms (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  theme text NOT NULL DEFAULT 'basic',
  owned_themes text[] NOT NULL DEFAULT ARRAY['basic']::text[],
  basic_room_color text NOT NULL DEFAULT 'white',
  owned_furniture text[] NOT NULL DEFAULT ARRAY['bed', 'desk', 'chair']::text[],
  placements jsonb NOT NULL DEFAULT '[
    {"uid":"p-bed","furnitureId":"bed","x":-2.12,"z":-1.7,"rot":0},
    {"uid":"p-desk","furnitureId":"desk","x":1.6,"z":-2.35,"rot":0},
    {"uid":"p-chair","furnitureId":"chair","x":1.6,"z":-1.35,"rot":3.141592653589793}
  ]'::jsonb,
  snapshots jsonb NOT NULL DEFAULT '{}'::jsonb,
  clovers integer NOT NULL DEFAULT 150,
  tickets integer NOT NULL DEFAULT 1,
  fashion_tickets integer NOT NULL DEFAULT 0,
  initial_grant_claimed boolean NOT NULL DEFAULT true,
  streak_count integer NOT NULL DEFAULT 0,
  last_diary_date text,
  diary_reward_dates text[] NOT NULL DEFAULT '{}'::text[],
  claimed_streaks integer[] NOT NULL DEFAULT '{}'::integer[],
  claimed_ticket_milestones integer[] NOT NULL DEFAULT '{}'::integer[],
  pending_streak_fashion integer[] NOT NULL DEFAULT '{}'::integer[],
  streak_ticket_paid integer[] NOT NULL DEFAULT '{}'::integer[],
  redeemed_coupons text[] NOT NULL DEFAULT '{}'::text[],
  attendance jsonb NOT NULL DEFAULT '{}'::jsonb,
  limited_claims jsonb NOT NULL DEFAULT '{}'::jsonb,
  character_look jsonb NOT NULL DEFAULT '{
    "skin":"#ffe6d5","hair":"bob","hairColor":"#7a5644","eyeShape":"dot","eyeColor":"#3d2c24",
    "expression":"default","top":"#ffb7c5","bottom":"#c6d8fb","shoes":"#fff6e0",
    "hat":"none","glasses":"none","headband":"none","back":"none"
  }'::jsonb,
  owned_fashion text[] NOT NULL DEFAULT '{}'::text[],
  gacha_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_rooms_theme_not_empty CHECK (char_length(btrim(theme)) > 0),
  CONSTRAINT user_rooms_clovers_non_negative CHECK (clovers >= 0),
  CONSTRAINT user_rooms_tickets_non_negative CHECK (tickets >= 0),
  CONSTRAINT user_rooms_fashion_tickets_non_negative CHECK (fashion_tickets >= 0),
  CONSTRAINT user_rooms_streak_non_negative CHECK (streak_count >= 0),
  CONSTRAINT user_rooms_last_diary_date_check CHECK (
    last_diary_date IS NULL OR last_diary_date ~ '^\d{4}-\d{2}-\d{2}$'
  )
);

COMMENT ON TABLE public.user_rooms IS 'Personal room state, unlocked themes/furniture, placements, streak, and reward ledgers (1:1 with auth.users).';
COMMENT ON COLUMN public.user_rooms.theme IS 'Currently applied personal room theme ID (e.g. basic, spring, summer, autumn, winter).';
COMMENT ON COLUMN public.user_rooms.owned_themes IS 'Unlocked personal room theme IDs.';

-- 9. Automatic updated_at & Monotonic Reward Ledger Preservation Trigger for public.user_rooms
CREATE OR REPLACE FUNCTION public.set_user_rooms_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    SELECT coalesce(array_agg(DISTINCT d ORDER BY d), '{}'::text[])
    INTO NEW.diary_reward_dates
    FROM (
      SELECT unnest(coalesce(OLD.diary_reward_dates, '{}'::text[])) AS d
      UNION
      SELECT unnest(coalesce(NEW.diary_reward_dates, '{}'::text[])) AS d
    ) AS merged_dates
    WHERE d IS NOT NULL AND d ~ '^\d{4}-\d{2}-\d{2}$';

    SELECT coalesce(array_agg(DISTINCT s ORDER BY s), '{}'::integer[])
    INTO NEW.claimed_streaks
    FROM (
      SELECT unnest(coalesce(OLD.claimed_streaks, '{}'::integer[])) AS s
      UNION
      SELECT unnest(coalesce(NEW.claimed_streaks, '{}'::integer[])) AS s
    ) AS merged_streaks
    WHERE s IS NOT NULL;

    SELECT coalesce(array_agg(DISTINCT m ORDER BY m), '{}'::integer[])
    INTO NEW.claimed_ticket_milestones
    FROM (
      SELECT unnest(coalesce(OLD.claimed_ticket_milestones, '{}'::integer[])) AS m
      UNION
      SELECT unnest(coalesce(NEW.claimed_ticket_milestones, '{}'::integer[])) AS m
    ) AS merged_tickets
    WHERE m IS NOT NULL;

    SELECT coalesce(array_agg(DISTINCT c ORDER BY c), '{}'::text[])
    INTO NEW.redeemed_coupons
    FROM (
      SELECT unnest(coalesce(OLD.redeemed_coupons, '{}'::text[])) AS c
      UNION
      SELECT unnest(coalesce(NEW.redeemed_coupons, '{}'::text[])) AS c
    ) AS merged_coupons
    WHERE c IS NOT NULL AND char_length(btrim(c)) > 0;

    IF OLD.last_diary_date IS NOT NULL AND (
      NEW.last_diary_date IS NULL OR NEW.last_diary_date < OLD.last_diary_date
    ) THEN
      NEW.last_diary_date := OLD.last_diary_date;
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.set_user_rooms_updated_at() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.set_user_rooms_updated_at() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_user_rooms_updated_at() TO authenticated;

DROP TRIGGER IF EXISTS trg_user_rooms_updated_at ON public.user_rooms;
CREATE TRIGGER trg_user_rooms_updated_at
  BEFORE UPDATE ON public.user_rooms
  FOR EACH ROW
  EXECUTE FUNCTION public.set_user_rooms_updated_at();

-- 10. Row Level Security (RLS) for public.user_rooms — Owner-only SELECT, INSERT, UPDATE
ALTER TABLE public.user_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_rooms FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.user_rooms FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON TABLE public.user_rooms TO authenticated;

DROP POLICY IF EXISTS "user_rooms_select_own" ON public.user_rooms;
CREATE POLICY "user_rooms_select_own"
  ON public.user_rooms
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "user_rooms_insert_own" ON public.user_rooms;
CREATE POLICY "user_rooms_insert_own"
  ON public.user_rooms
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "user_rooms_update_own" ON public.user_rooms;
CREATE POLICY "user_rooms_update_own"
  ON public.user_rooms
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 11. Auto-create Profile & Default User Room on New User Signup (Trigger on auth.users)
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

  INSERT INTO public.user_rooms (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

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

INSERT INTO public.user_rooms (user_id)
SELECT id FROM auth.users
ON CONFLICT (user_id) DO NOTHING;

ALTER TABLE public.user_rooms
  ADD COLUMN IF NOT EXISTS redeemed_coupons text[] NOT NULL DEFAULT '{}'::text[];

-- 11-1b. Atomic Coupon Redemption RPC (SECURITY DEFINER)
CREATE OR REPLACE FUNCTION public.redeem_coupon(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_code text;
  v_room public.user_rooms%ROWTYPE;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to redeem a coupon.'
      USING ERRCODE = '42501';
  END IF;

  v_code := lower(btrim(coalesce(p_code, '')));
  IF v_code <> 'webpiending' THEN
    RAISE EXCEPTION 'Invalid coupon code.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.user_rooms (user_id)
  VALUES (v_uid)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT *
  INTO v_room
  FROM public.user_rooms
  WHERE user_id = v_uid
  FOR UPDATE;

  IF v_code = ANY(coalesce(v_room.redeemed_coupons, '{}'::text[])) THEN
    RAISE EXCEPTION 'Coupon already redeemed.'
      USING ERRCODE = '23505';
  END IF;

  UPDATE public.user_rooms
  SET
    clovers = clovers + 10000,
    tickets = tickets + 4,
    redeemed_coupons = array_append(coalesce(redeemed_coupons, '{}'::text[]), v_code),
    updated_at = now()
  WHERE user_id = v_uid
  RETURNING * INTO v_room;

  RETURN jsonb_build_object(
    'code', v_code,
    'addedClovers', 10000,
    'addedTickets', 4,
    'clovers', v_room.clovers,
    'tickets', v_room.tickets,
    'redeemedCoupons', to_jsonb(coalesce(v_room.redeemed_coupons, '{}'::text[]))
  );
END;
$$;

ALTER FUNCTION public.redeem_coupon(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.redeem_coupon(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_coupon(text) TO authenticated;

-- 11-2. Atomic Personal Diary Creation & First-of-Day v9 Reward RPC (SECURITY DEFINER)
-- Atomically validates KST today + representative keyword, locks the caller's user_rooms row
-- (FOR UPDATE) to prevent concurrent duplicate reward payouts, inserts the diary, and grants
-- the v9 streak clovers (24/30/35) + streak milestones (+20 at 7/14/21/28) + cumulative ticket
-- milestones (+1 at 7/14/21/28) only on the first diary of the KST date.
-- Never touches 3D room snapshots (snapshots are managed independently by personal room edits).
CREATE OR REPLACE FUNCTION public.create_personal_diary(
  p_date text,
  p_score smallint,
  p_text text,
  p_emotion text,
  p_keywords text[],
  p_selected_keywords text[],
  p_summary text DEFAULT '',
  p_analysis_source text DEFAULT 'sample',
  p_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_kst_today text;
  v_trimmed_text text;
  v_rep_kw text;
  v_room public.user_rooms%ROWTYPE;
  v_diary public.diaries%ROWTYPE;
  v_prior_diary_exists boolean;
  v_first_today boolean;
  v_all_dates text[];
  v_cur_date date;
  v_streak integer := 0;
  v_base_clovers integer := 0;
  v_milestone_clovers integer := 0;
  v_earned_tickets integer := 0;
  v_next_reward_dates text[];
  v_total_diary_days integer;
  v_next_claimed_streaks integer[];
  v_next_claimed_tickets integer[];
  v_new_streak_milestones integer[] := '{}'::integer[];
  v_new_ticket_milestones integer[] := '{}'::integer[];
  v_milestone integer;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to create a diary.'
      USING ERRCODE = '42501';
  END IF;

  v_kst_today := to_char(timezone('Asia/Seoul', now()), 'YYYY-MM-DD');
  IF p_date IS NULL OR btrim(p_date) IS DISTINCT FROM v_kst_today THEN
    RAISE EXCEPTION 'Only today''s diary (KST) can be created.'
      USING ERRCODE = '22023';
  END IF;

  v_trimmed_text := btrim(coalesce(p_text, ''));
  IF char_length(v_trimmed_text) = 0 THEN
    RAISE EXCEPTION 'Diary text must not be empty.'
      USING ERRCODE = '23514';
  END IF;

  IF p_score IS NULL OR p_score < 1 OR p_score > 10 THEN
    RAISE EXCEPTION 'Diary score must be between 1 and 10.'
      USING ERRCODE = '23514';
  END IF;

  IF p_selected_keywords IS NULL
     OR p_keywords IS NULL
     OR cardinality(p_selected_keywords) < 1
     OR cardinality(p_selected_keywords) > 3
     OR cardinality(p_keywords) < 1
     OR array_position(p_selected_keywords, NULL) IS NOT NULL
     OR array_position(p_keywords, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'Between 1 and 3 keywords from extracted keywords must be selected.'
      USING ERRCODE = '23514';
  END IF;

  v_rep_kw := btrim(coalesce(p_selected_keywords[1], ''));
  IF char_length(v_rep_kw) = 0
     OR (v_rep_kw = ANY(p_keywords)) IS NOT TRUE
     OR (p_selected_keywords <@ p_keywords) IS NOT TRUE THEN
    RAISE EXCEPTION 'Between 1 and 3 keywords from extracted keywords must be selected.'
      USING ERRCODE = '23514';
  END IF;

  -- Ensure user_rooms row exists and acquire row-level lock to serialize concurrent diary reward checks
  INSERT INTO public.user_rooms (user_id)
  VALUES (v_uid)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT *
  INTO v_room
  FROM public.user_rooms
  WHERE user_id = v_uid
  FOR UPDATE;

  -- Idempotent retry safety if p_id was already committed by this user in a prior attempt whose response was lost
  IF p_id IS NOT NULL THEN
    SELECT *
    INTO v_diary
    FROM public.diaries AS d
    WHERE d.id = p_id
      AND d.user_id = v_uid;

    IF FOUND THEN
      RETURN jsonb_build_object(
        'diary', to_jsonb(v_diary),
        'reward', jsonb_build_object(
          'firstOfDay', false,
          'earned', 0,
          'milestoneClovers', 0,
          'totalEarnedClovers', 0,
          'earnedTickets', 0,
          'newStreakMilestones', '[]'::jsonb,
          'newTicketMilestones', '[]'::jsonb,
          'streak', greatest(1, v_room.streak_count),
          'totalDiaryDays', cardinality(coalesce(v_room.diary_reward_dates, '{}'::text[])),
          'clovers', v_room.clovers,
          'tickets', v_room.tickets,
          'diaryRewardDates', to_jsonb(coalesce(v_room.diary_reward_dates, '{}'::text[])),
          'claimedStreaks', to_jsonb(coalesce(v_room.claimed_streaks, '{}'::integer[])),
          'claimedTicketMilestones', to_jsonb(coalesce(v_room.claimed_ticket_milestones, '{}'::integer[]))
        )
      );
    END IF;
  END IF;

  -- Check if a diary already existed for this user on KST today before this insert
  SELECT EXISTS (
    SELECT 1
    FROM public.diaries AS d
    WHERE d.user_id = v_uid
      AND d.date = v_kst_today
  )
  INTO v_prior_diary_exists;

  PERFORM set_config('webpiending.allow_diary_insert', 'on', true);

  -- Insert the new diary row (always generates a distinct UUID row; never overwrites prior entries)
  INSERT INTO public.diaries (
    id,
    user_id,
    date,
    score,
    text,
    emotion,
    keywords,
    selected_keywords,
    summary,
    analysis_source
  )
  VALUES (
    coalesce(p_id, gen_random_uuid()),
    v_uid,
    v_kst_today,
    p_score,
    v_trimmed_text,
    p_emotion,
    p_keywords,
    p_selected_keywords,
    coalesce(p_summary, ''),
    coalesce(p_analysis_source, 'sample')
  )
  RETURNING * INTO v_diary;

  -- Compute consecutive diary streak ending at KST today (multiple diaries on the same date count once)
  SELECT array_agg(DISTINCT d_date)
  INTO v_all_dates
  FROM (
    SELECT unnest(coalesce(v_room.diary_reward_dates, '{}'::text[])) AS d_date
    UNION
    SELECT d.date AS d_date
    FROM public.diaries AS d
    WHERE d.user_id = v_uid
  ) AS combined
  WHERE d_date ~ '^\d{4}-\d{2}-\d{2}$';

  v_cur_date := v_kst_today::date;
  WHILE to_char(v_cur_date, 'YYYY-MM-DD') = ANY(coalesce(v_all_dates, '{}'::text[])) LOOP
    v_streak := v_streak + 1;
    v_cur_date := v_cur_date - 1;
  END LOOP;

  IF v_streak < 1 THEN
    v_streak := 1;
  END IF;

  -- First-of-day reward eligibility: neither paid in diary_reward_dates ledger nor had a prior diary today
  v_first_today := NOT (v_kst_today = ANY(coalesce(v_room.diary_reward_dates, '{}'::text[])))
                   AND NOT v_prior_diary_exists;

  v_next_reward_dates := coalesce(v_room.diary_reward_dates, '{}'::text[]);
  v_next_claimed_streaks := coalesce(v_room.claimed_streaks, '{}'::integer[]);
  v_next_claimed_tickets := coalesce(v_room.claimed_ticket_milestones, '{}'::integer[]);

  IF v_first_today THEN
    IF v_streak <= 7 THEN
      v_base_clovers := 24;
    ELSIF v_streak <= 21 THEN
      v_base_clovers := 30;
    ELSE
      v_base_clovers := 35;
    END IF;

    v_next_reward_dates := array_append(v_next_reward_dates, v_kst_today);
    v_total_diary_days := cardinality(v_next_reward_dates);

    FOREACH v_milestone IN ARRAY ARRAY[7, 14, 21, 28] LOOP
      IF v_streak >= v_milestone AND NOT (v_milestone = ANY(v_next_claimed_streaks)) THEN
        v_milestone_clovers := v_milestone_clovers + 20;
        v_next_claimed_streaks := array_append(v_next_claimed_streaks, v_milestone);
        v_new_streak_milestones := array_append(v_new_streak_milestones, v_milestone);
      END IF;

      IF v_total_diary_days >= v_milestone AND NOT (v_milestone = ANY(v_next_claimed_tickets)) THEN
        v_earned_tickets := v_earned_tickets + 1;
        v_next_claimed_tickets := array_append(v_next_claimed_tickets, v_milestone);
        v_new_ticket_milestones := array_append(v_new_ticket_milestones, v_milestone);
      END IF;
    END LOOP;

    UPDATE public.user_rooms
    SET
      clovers = v_room.clovers + v_base_clovers + v_milestone_clovers,
      tickets = v_room.tickets + v_earned_tickets,
      streak_count = v_streak,
      last_diary_date = v_kst_today,
      diary_reward_dates = v_next_reward_dates,
      claimed_streaks = v_next_claimed_streaks,
      claimed_ticket_milestones = v_next_claimed_tickets
    WHERE user_id = v_uid
    RETURNING * INTO v_room;
  ELSE
    v_total_diary_days := cardinality(v_next_reward_dates);

    UPDATE public.user_rooms
    SET
      streak_count = v_streak,
      last_diary_date = v_kst_today
    WHERE user_id = v_uid
    RETURNING * INTO v_room;
  END IF;

  RETURN jsonb_build_object(
    'diary', to_jsonb(v_diary),
    'reward', jsonb_build_object(
      'firstOfDay', v_first_today,
      'earned', v_base_clovers,
      'milestoneClovers', v_milestone_clovers,
      'totalEarnedClovers', v_base_clovers + v_milestone_clovers,
      'earnedTickets', v_earned_tickets,
      'newStreakMilestones', to_jsonb(v_new_streak_milestones),
      'newTicketMilestones', to_jsonb(v_new_ticket_milestones),
      'streak', v_streak,
      'totalDiaryDays', v_total_diary_days,
      'clovers', v_room.clovers,
      'tickets', v_room.tickets,
      'diaryRewardDates', to_jsonb(v_room.diary_reward_dates),
      'claimedStreaks', to_jsonb(v_room.claimed_streaks),
      'claimedTicketMilestones', to_jsonb(v_room.claimed_ticket_milestones)
    )
  );
END;
$$;

ALTER FUNCTION public.create_personal_diary(text, smallint, text, text, text[], text[], text, text, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_personal_diary(text, smallint, text, text, text[], text[], text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_personal_diary(text, smallint, text, text, text[], text[], text, text, uuid) TO authenticated;

-- =============================================================================
-- 12. Shared Rooms · Invite Codes · Members · Diaries · Comments · Chat Messages — Step 7
-- =============================================================================

-- 12-1. public.shared_rooms
CREATE TABLE IF NOT EXISTS public.shared_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  code varchar(6) NOT NULL CONSTRAINT shared_rooms_code_key UNIQUE,
  host_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  level smallint NOT NULL DEFAULT 1,
  color text NOT NULL DEFAULT 'mint',
  theme text NOT NULL DEFAULT 'basic',
  owned_themes text[] NOT NULL DEFAULT ARRAY['basic']::text[],
  owned_furniture text[] NOT NULL DEFAULT ARRAY['bed', 'desk', 'chair', 'sofa', 'plant', 'vase']::text[],
  placements jsonb NOT NULL DEFAULT '[
    {"uid":"s-sofa","furnitureId":"sofa","x":-1.0,"z":-2.4,"rot":0},
    {"uid":"s-rug","furnitureId":"rug","x":0,"z":0.3,"rot":0},
    {"uid":"s-plant","furnitureId":"plant","x":2.4,"z":-2.4,"rot":0}
  ]'::jsonb,
  clovers integer NOT NULL DEFAULT 0,
  tickets integer NOT NULL DEFAULT 0,
  badges jsonb NOT NULL DEFAULT '{}'::jsonb,
  member_days jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shared_rooms_name_not_empty CHECK (char_length(btrim(name)) BETWEEN 1 AND 50),
  CONSTRAINT shared_rooms_code_format_check CHECK (code ~ '^[A-Z0-9]{6}$'),
  CONSTRAINT shared_rooms_level_range_check CHECK (level BETWEEN 1 AND 3),
  CONSTRAINT shared_rooms_clovers_non_negative CHECK (clovers >= 0),
  CONSTRAINT shared_rooms_tickets_non_negative CHECK (tickets >= 0)
);

CREATE INDEX IF NOT EXISTS idx_shared_rooms_host_id
  ON public.shared_rooms (host_id);

COMMENT ON TABLE public.shared_rooms IS 'Shared rooms created by users, joined via 6-character invite code.';

-- 12-2. public.shared_room_members
CREATE TABLE IF NOT EXISTS public.shared_room_members (
  room_id uuid NOT NULL REFERENCES public.shared_rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  display_name text NOT NULL DEFAULT '친구',
  color text NOT NULL DEFAULT '#ffb7c5',
  x real NOT NULL DEFAULT 0,
  z real NOT NULL DEFAULT 1,
  can_decorate boolean NOT NULL DEFAULT false,
  can_purchase boolean NOT NULL DEFAULT false,
  joined_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_shared_room_members_user_id
  ON public.shared_room_members (user_id);

COMMENT ON TABLE public.shared_room_members IS 'Members belonging to a shared room, with character position and permissions.';

-- 12-3. public.shared_room_diaries
CREATE TABLE IF NOT EXISTS public.shared_room_diaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.shared_rooms(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  author_name text NOT NULL DEFAULT '친구',
  date text NOT NULL,
  text text NOT NULL,
  first_of_day boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz,
  CONSTRAINT shared_room_diaries_date_format CHECK (date ~ '^\d{4}-\d{2}-\d{2}$'),
  CONSTRAINT shared_room_diaries_text_check CHECK (char_length(btrim(text)) BETWEEN 1 AND 500)
);

CREATE INDEX IF NOT EXISTS idx_shared_room_diaries_room_date
  ON public.shared_room_diaries (room_id, date DESC, created_at ASC);

-- 12-4. public.shared_room_comments
CREATE TABLE IF NOT EXISTS public.shared_room_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  diary_id uuid NOT NULL REFERENCES public.shared_room_diaries(id) ON DELETE CASCADE,
  room_id uuid NOT NULL REFERENCES public.shared_rooms(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  author_name text NOT NULL DEFAULT '친구',
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz,
  CONSTRAINT shared_room_comments_text_check CHECK (char_length(btrim(text)) BETWEEN 1 AND 200)
);

CREATE INDEX IF NOT EXISTS idx_shared_room_comments_room_diary
  ON public.shared_room_comments (room_id, diary_id, created_at ASC);

-- 12-5. public.shared_room_messages (shared room chat / guestbook messages)
CREATE TABLE IF NOT EXISTS public.shared_room_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.shared_rooms(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  author_name text NOT NULL DEFAULT '친구',
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shared_room_messages_text_check CHECK (char_length(btrim(text)) BETWEEN 1 AND 300)
);

CREATE INDEX IF NOT EXISTS idx_shared_room_messages_room_created
  ON public.shared_room_messages (room_id, created_at ASC);

-- 13. Automatic updated_at Triggers for Shared Room Tables
CREATE OR REPLACE FUNCTION public.set_shared_updated_at()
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

ALTER FUNCTION public.set_shared_updated_at() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.set_shared_updated_at() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_shared_updated_at() TO authenticated;

DROP TRIGGER IF EXISTS trg_shared_rooms_updated_at ON public.shared_rooms;
CREATE TRIGGER trg_shared_rooms_updated_at
  BEFORE UPDATE ON public.shared_rooms
  FOR EACH ROW
  EXECUTE FUNCTION public.set_shared_updated_at();

DROP TRIGGER IF EXISTS trg_shared_room_members_updated_at ON public.shared_room_members;
CREATE TRIGGER trg_shared_room_members_updated_at
  BEFORE UPDATE ON public.shared_room_members
  FOR EACH ROW
  EXECUTE FUNCTION public.set_shared_updated_at();

DROP TRIGGER IF EXISTS trg_shared_room_diaries_updated_at ON public.shared_room_diaries;
CREATE TRIGGER trg_shared_room_diaries_updated_at
  BEFORE UPDATE ON public.shared_room_diaries
  FOR EACH ROW
  EXECUTE FUNCTION public.set_shared_updated_at();

DROP TRIGGER IF EXISTS trg_shared_room_comments_updated_at ON public.shared_room_comments;
CREATE TRIGGER trg_shared_room_comments_updated_at
  BEFORE UPDATE ON public.shared_room_comments
  FOR EACH ROW
  EXECUTE FUNCTION public.set_shared_updated_at();

-- 13-2. Auto-register host in public.shared_room_members whenever a shared room is created
CREATE OR REPLACE FUNCTION public.handle_new_shared_room()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_nick text;
BEGIN
  SELECT coalesce(nullif(btrim(p.nickname), ''), '나')
  INTO v_nick
  FROM public.profiles AS p
  WHERE p.id = NEW.host_id;

  INSERT INTO public.shared_room_members (
    room_id,
    user_id,
    display_name,
    color,
    x,
    z,
    can_decorate,
    can_purchase
  )
  VALUES (
    NEW.id,
    NEW.host_id,
    coalesce(v_nick, '나'),
    '#ffb7c5',
    0,
    0.8,
    true,
    true
  )
  ON CONFLICT (room_id, user_id) DO UPDATE
  SET
    can_decorate = true,
    can_purchase = true;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.handle_new_shared_room() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.handle_new_shared_room() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_on_shared_room_created ON public.shared_rooms;
CREATE TRIGGER trg_on_shared_room_created
  AFTER INSERT ON public.shared_rooms
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_shared_room();

-- 14. Non-recursive Membership & Host Check Helper Functions (SECURITY DEFINER)
CREATE OR REPLACE FUNCTION public.is_shared_room_member(target_room_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL OR target_room_id IS NULL THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.shared_room_members AS m
    WHERE m.room_id = target_room_id
      AND m.user_id = v_uid
  );
END;
$$;

ALTER FUNCTION public.is_shared_room_member(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_shared_room_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_shared_room_member(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.is_shared_room_host(target_room_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL OR target_room_id IS NULL THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.shared_rooms AS r
    WHERE r.id = target_room_id
      AND r.host_id = v_uid
  );
END;
$$;

ALTER FUNCTION public.is_shared_room_host(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.is_shared_room_host(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_shared_room_host(uuid) TO authenticated;

-- 15. Row Level Security (RLS) for Shared Room Tables — Member-only Access
ALTER TABLE public.shared_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_rooms FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.shared_rooms FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.shared_rooms TO authenticated;

DROP POLICY IF EXISTS "shared_rooms_select_member" ON public.shared_rooms;
CREATE POLICY "shared_rooms_select_member"
  ON public.shared_rooms
  FOR SELECT
  TO authenticated
  USING (host_id = auth.uid() OR public.is_shared_room_member(id));

DROP POLICY IF EXISTS "shared_rooms_insert_host" ON public.shared_rooms;
CREATE POLICY "shared_rooms_insert_host"
  ON public.shared_rooms
  FOR INSERT
  TO authenticated
  WITH CHECK (host_id = auth.uid());

DROP POLICY IF EXISTS "shared_rooms_update_member" ON public.shared_rooms;
CREATE POLICY "shared_rooms_update_member"
  ON public.shared_rooms
  FOR UPDATE
  TO authenticated
  USING (host_id = auth.uid() OR public.is_shared_room_member(id))
  WITH CHECK (host_id = auth.uid() OR public.is_shared_room_member(id));

DROP POLICY IF EXISTS "shared_rooms_delete_host" ON public.shared_rooms;
CREATE POLICY "shared_rooms_delete_host"
  ON public.shared_rooms
  FOR DELETE
  TO authenticated
  USING (host_id = auth.uid());

-- RLS for public.shared_room_members
ALTER TABLE public.shared_room_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_room_members FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.shared_room_members FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.shared_room_members TO authenticated;

DROP POLICY IF EXISTS "shared_room_members_select_member" ON public.shared_room_members;
CREATE POLICY "shared_room_members_select_member"
  ON public.shared_room_members
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_shared_room_member(room_id) OR public.is_shared_room_host(room_id));

DROP POLICY IF EXISTS "shared_room_members_insert_host" ON public.shared_room_members;
CREATE POLICY "shared_room_members_insert_host"
  ON public.shared_room_members
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.is_shared_room_host(room_id));

DROP POLICY IF EXISTS "shared_room_members_update_self_or_host" ON public.shared_room_members;
CREATE POLICY "shared_room_members_update_self_or_host"
  ON public.shared_room_members
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid() OR public.is_shared_room_host(room_id))
  WITH CHECK (user_id = auth.uid() OR public.is_shared_room_host(room_id));

DROP POLICY IF EXISTS "shared_room_members_delete_self_or_host" ON public.shared_room_members;
CREATE POLICY "shared_room_members_delete_self_or_host"
  ON public.shared_room_members
  FOR DELETE
  TO authenticated
  USING (user_id = auth.uid() OR public.is_shared_room_host(room_id));

-- RLS for public.shared_room_diaries
ALTER TABLE public.shared_room_diaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_room_diaries FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.shared_room_diaries FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.shared_room_diaries TO authenticated;

DROP POLICY IF EXISTS "shared_room_diaries_select_member" ON public.shared_room_diaries;
CREATE POLICY "shared_room_diaries_select_member"
  ON public.shared_room_diaries
  FOR SELECT
  TO authenticated
  USING (public.is_shared_room_member(room_id));

DROP POLICY IF EXISTS "shared_room_diaries_insert_member" ON public.shared_room_diaries;
CREATE POLICY "shared_room_diaries_insert_member"
  ON public.shared_room_diaries
  FOR INSERT
  TO authenticated
  WITH CHECK (author_id = auth.uid() AND public.is_shared_room_member(room_id));

DROP POLICY IF EXISTS "shared_room_diaries_update_author" ON public.shared_room_diaries;
CREATE POLICY "shared_room_diaries_update_author"
  ON public.shared_room_diaries
  FOR UPDATE
  TO authenticated
  USING (author_id = auth.uid() AND public.is_shared_room_member(room_id))
  WITH CHECK (author_id = auth.uid() AND public.is_shared_room_member(room_id));

DROP POLICY IF EXISTS "shared_room_diaries_delete_author" ON public.shared_room_diaries;
CREATE POLICY "shared_room_diaries_delete_author"
  ON public.shared_room_diaries
  FOR DELETE
  TO authenticated
  USING (author_id = auth.uid() AND public.is_shared_room_member(room_id));

-- RLS for public.shared_room_comments
ALTER TABLE public.shared_room_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_room_comments FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.shared_room_comments FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.shared_room_comments TO authenticated;

DROP POLICY IF EXISTS "shared_room_comments_select_member" ON public.shared_room_comments;
CREATE POLICY "shared_room_comments_select_member"
  ON public.shared_room_comments
  FOR SELECT
  TO authenticated
  USING (public.is_shared_room_member(room_id));

DROP POLICY IF EXISTS "shared_room_comments_insert_member" ON public.shared_room_comments;
CREATE POLICY "shared_room_comments_insert_member"
  ON public.shared_room_comments
  FOR INSERT
  TO authenticated
  WITH CHECK (author_id = auth.uid() AND public.is_shared_room_member(room_id));

DROP POLICY IF EXISTS "shared_room_comments_update_author" ON public.shared_room_comments;
CREATE POLICY "shared_room_comments_update_author"
  ON public.shared_room_comments
  FOR UPDATE
  TO authenticated
  USING (author_id = auth.uid() AND public.is_shared_room_member(room_id))
  WITH CHECK (author_id = auth.uid() AND public.is_shared_room_member(room_id));

DROP POLICY IF EXISTS "shared_room_comments_delete_author" ON public.shared_room_comments;
CREATE POLICY "shared_room_comments_delete_author"
  ON public.shared_room_comments
  FOR DELETE
  TO authenticated
  USING (author_id = auth.uid() AND public.is_shared_room_member(room_id));

-- RLS for public.shared_room_messages
ALTER TABLE public.shared_room_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_room_messages FORCE ROW LEVEL SECURITY;
ALTER TABLE public.shared_room_messages REPLICA IDENTITY FULL;
REVOKE ALL ON TABLE public.shared_room_messages FROM PUBLIC, anon;
GRANT SELECT, INSERT, DELETE ON TABLE public.shared_room_messages TO authenticated;

DROP POLICY IF EXISTS "shared_room_messages_select_member" ON public.shared_room_messages;
CREATE POLICY "shared_room_messages_select_member"
  ON public.shared_room_messages
  FOR SELECT
  TO authenticated
  USING (public.is_shared_room_member(room_id) OR public.is_shared_room_host(room_id));

DROP POLICY IF EXISTS "shared_room_messages_insert_member" ON public.shared_room_messages;
CREATE POLICY "shared_room_messages_insert_member"
  ON public.shared_room_messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    author_id = auth.uid()
    AND (public.is_shared_room_member(room_id) OR public.is_shared_room_host(room_id))
  );

DROP POLICY IF EXISTS "shared_room_messages_delete_author" ON public.shared_room_messages;
CREATE POLICY "shared_room_messages_delete_author"
  ON public.shared_room_messages
  FOR DELETE
  TO authenticated
  USING (
    author_id = auth.uid()
    AND (public.is_shared_room_member(room_id) OR public.is_shared_room_host(room_id))
  );

-- Enable Supabase Realtime postgres_changes broadcast for public.shared_room_messages (idempotent)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication
    WHERE pubname = 'supabase_realtime'
  ) THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'shared_room_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.shared_room_messages;
  END IF;
END;
$$;

-- 16. Safe Invite-Code Join RPC Function (SECURITY DEFINER)
-- Looks up a shared room by its 6-character code and adds the authenticated caller
-- as a member without exposing the full shared_rooms table to non-members.
CREATE OR REPLACE FUNCTION public.join_shared_room_by_code(invite_code text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_code text;
  v_room_id uuid;
  v_nickname text;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to join a shared room.'
      USING ERRCODE = '42501';
  END IF;

  v_code := upper(btrim(coalesce(invite_code, '')));
  IF v_code !~ '^[A-Z0-9]{6}$' THEN
    RAISE EXCEPTION 'Invalid invite code format.'
      USING ERRCODE = '22023';
  END IF;

  SELECT r.id
  INTO v_room_id
  FROM public.shared_rooms AS r
  WHERE r.code = v_code
  LIMIT 1;

  IF v_room_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT coalesce(nullif(btrim(p.nickname), ''), '친구')
  INTO v_nickname
  FROM public.profiles AS p
  WHERE p.id = v_uid;

  v_nickname := coalesce(v_nickname, '친구');

  INSERT INTO public.shared_room_members (
    room_id,
    user_id,
    display_name,
    color,
    x,
    z,
    can_decorate,
    can_purchase
  )
  VALUES (
    v_room_id,
    v_uid,
    v_nickname,
    '#c6d8fb',
    0,
    1.5,
    false,
    false
  )
  ON CONFLICT (room_id, user_id) DO NOTHING;

  RETURN v_room_id;
END;
$$;

ALTER FUNCTION public.join_shared_room_by_code(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.join_shared_room_by_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_shared_room_by_code(text) TO authenticated;

-- 17. Reload PostgREST schema cache immediately
NOTIFY pgrst, 'reload schema';
