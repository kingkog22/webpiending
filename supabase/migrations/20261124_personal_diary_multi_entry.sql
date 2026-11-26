-- =============================================================================
-- Migration: Personal Diary Multi-Entry, KST Today Write Guard & Atomic v9 Reward RPC
-- File: supabase/migrations/20261124_personal_diary_multi_entry.sql
-- =============================================================================
-- Idempotent & Non-Destructive:
--   - Preserves all existing member profiles, diaries, user_rooms, rewards, and snapshots.
--   - Drops only the legacy 1-diary-per-day UNIQUE(user_id, date) constraint.
--   - Adds composite index (user_id, date DESC, created_at DESC) for latest-first queries.
--   - Enforces KST today-only INSERT/UPDATE/DELETE, immutable created_at/date/user_id on edit,
--     and 1 representative keyword validation on new writes.
--   - Adds SECURITY DEFINER RPC public.create_personal_diary with FOR UPDATE row locking
--     to atomically insert a diary and grant the v9 first-diary-of-day reward once per KST date.
-- =============================================================================

-- 1. Drop legacy 1-diary-per-day UNIQUE constraint (preserves all existing diary rows)
ALTER TABLE public.diaries
  DROP CONSTRAINT IF EXISTS diaries_user_id_date_key;

-- 2. Replace index with composite index for latest-first (created_at DESC) queries per date
DROP INDEX IF EXISTS public.idx_diaries_user_id_date;
CREATE INDEX IF NOT EXISTS idx_diaries_user_id_date_created
  ON public.diaries (user_id, date DESC, created_at DESC);

COMMENT ON TABLE public.diaries IS 'Personal emotion diaries (multiple independent diaries per user per KST date YYYY-MM-DD, ordered by created_at DESC).';
COMMENT ON COLUMN public.diaries.date IS 'Diary date in KST (YYYY-MM-DD). Only KST today can be created, updated, or deleted.';

-- 3. Trigger function enforcing KST today writes, immutable created_at/date/user_id, and 1 representative keyword
CREATE OR REPLACE FUNCTION public.set_diaries_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_kst_today text;
BEGIN
  v_kst_today := to_char(timezone('Asia/Seoul', now()), 'YYYY-MM-DD');

  IF TG_OP = 'INSERT' THEN
    IF NEW.date IS DISTINCT FROM v_kst_today THEN
      RAISE EXCEPTION 'Only today''s diary (KST) can be created.'
        USING ERRCODE = '22023';
    END IF;

    IF cardinality(NEW.selected_keywords) <> 1 OR NOT (NEW.selected_keywords[1] = ANY(NEW.keywords)) THEN
      RAISE EXCEPTION 'Exactly one representative keyword from extracted keywords must be selected.'
        USING ERRCODE = '23514';
    END IF;

    NEW.created_at := coalesce(NEW.created_at, now());
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.date IS DISTINCT FROM v_kst_today THEN
      RAISE EXCEPTION 'Past diaries cannot be modified.'
        USING ERRCODE = '22023';
    END IF;

    IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.date IS DISTINCT FROM OLD.date THEN
      RAISE EXCEPTION 'Diary author and date cannot be changed.'
        USING ERRCODE = '22023';
    END IF;

    IF NEW.selected_keywords IS DISTINCT FROM OLD.selected_keywords THEN
      IF cardinality(NEW.selected_keywords) <> 1 OR NOT (NEW.selected_keywords[1] = ANY(NEW.keywords)) THEN
        RAISE EXCEPTION 'Exactly one representative keyword from extracted keywords must be selected.'
          USING ERRCODE = '23514';
      END IF;
    END IF;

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

-- 4. Update RLS Policies on public.diaries (SELECT all own diaries; INSERT/UPDATE/DELETE only own KST today diaries)
ALTER TABLE public.diaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diaries FORCE ROW LEVEL SECURITY;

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

-- 5. Atomic Personal Diary Creation & First-of-Day v9 Reward RPC (SECURITY DEFINER)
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
  IF coalesce(btrim(p_date), '') IS DISTINCT FROM v_kst_today THEN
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
     OR cardinality(p_selected_keywords) <> 1
     OR p_keywords IS NULL
     OR NOT (p_selected_keywords[1] = ANY(p_keywords)) THEN
    RAISE EXCEPTION 'Exactly one representative keyword from extracted keywords must be selected.'
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.user_rooms (user_id)
  VALUES (v_uid)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT *
  INTO v_room
  FROM public.user_rooms
  WHERE user_id = v_uid
  FOR UPDATE;

  SELECT EXISTS (
    SELECT 1
    FROM public.diaries AS d
    WHERE d.user_id = v_uid
      AND d.date = v_kst_today
  )
  INTO v_prior_diary_exists;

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
    coalesce(p_keywords, '{}'::text[]),
    p_selected_keywords,
    coalesce(p_summary, ''),
    coalesce(p_analysis_source, 'sample')
  )
  RETURNING * INTO v_diary;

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

-- 6. Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';

