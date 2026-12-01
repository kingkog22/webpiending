-- =============================================================================
-- Migration: 20261130_shared_room_mvp_core.sql
-- Purpose:
--   1. Reuse the 5 existing shared-room tables (shared_rooms, shared_room_members,
--      shared_room_diaries, shared_room_comments, shared_room_messages).
--   2. Add the 3 missing tables:
--        - public.shared_room_reward_claims (daily +5 attendance & +10 first diary ledger)
--        - public.shared_room_layout_locks  (single-editor furniture lock, 60s TTL)
--        - public.shared_room_activity_logs (system activity event feed, separate from chat)
--   3. Add layout_revision to public.shared_rooms and tighten name length to 1..20 chars.
--   4. Add protective triggers and 15 SECURITY DEFINER RPCs for room preview/join (max 4),
--      leave/delete/host transfer, member permissions, sequential room expansion,
--      daily attendance (+5) & first diary (+10) rewards, author today-only diary delete,
--      host-only 16-item furniture purchase, and layout lock/heartbeat/release/save.
-- =============================================================================

BEGIN;

-- =============================================================================
-- 1. Extend public.shared_rooms (layout_revision + 1..20 char room name constraint)
-- =============================================================================
ALTER TABLE public.shared_rooms
  ADD COLUMN IF NOT EXISTS layout_revision integer NOT NULL DEFAULT 1;

-- Safely normalize any existing room name outside 1..20 chars before adding constraint
UPDATE public.shared_rooms
SET name = CASE
  WHEN char_length(btrim(name)) = 0 THEN '새 공유룸'
  WHEN char_length(btrim(name)) > 20 THEN left(btrim(name), 20)
  ELSE btrim(name)
END
WHERE char_length(btrim(name)) < 1 OR char_length(btrim(name)) > 20;

ALTER TABLE public.shared_rooms
  DROP CONSTRAINT IF EXISTS shared_rooms_name_not_empty;

ALTER TABLE public.shared_rooms
  ADD CONSTRAINT shared_rooms_name_not_empty
  CHECK (char_length(btrim(name)) BETWEEN 1 AND 20);

-- =============================================================================
-- 2. Create Missing Shared-Room Tables (3 Tables)
-- =============================================================================

-- 2-1. public.shared_room_reward_claims
CREATE TABLE IF NOT EXISTS public.shared_room_reward_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.shared_rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  reward_type text NOT NULL,
  reward_date text NOT NULL,
  amount integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shared_room_reward_claims_type_check
    CHECK (reward_type IN ('attendance', 'first_diary')),
  CONSTRAINT shared_room_reward_claims_date_check
    CHECK (reward_date ~ '^\d{4}-\d{2}-\d{2}$'),
  CONSTRAINT shared_room_reward_claims_amount_check
    CHECK (amount > 0),
  CONSTRAINT shared_room_reward_claims_unique_daily
    UNIQUE (room_id, user_id, reward_type, reward_date)
);

CREATE INDEX IF NOT EXISTS idx_shared_room_reward_claims_room_date
  ON public.shared_room_reward_claims (room_id, reward_date DESC);

-- 2-2. public.shared_room_layout_locks
CREATE TABLE IF NOT EXISTS public.shared_room_layout_locks (
  room_id uuid PRIMARY KEY REFERENCES public.shared_rooms(id) ON DELETE CASCADE,
  editor_user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  lock_token uuid NOT NULL DEFAULT gen_random_uuid(),
  lock_revision integer NOT NULL DEFAULT 1,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '60 seconds'),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2-3. public.shared_room_activity_logs
CREATE TABLE IF NOT EXISTS public.shared_room_activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.shared_rooms(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_name text NOT NULL DEFAULT '멤버',
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shared_room_activity_logs_event_type_check
    CHECK (char_length(btrim(event_type)) BETWEEN 1 AND 50)
);

CREATE INDEX IF NOT EXISTS idx_shared_room_activity_logs_room_created
  ON public.shared_room_activity_logs (room_id, created_at ASC);

-- =============================================================================
-- 3. RLS Policies for New Shared-Room Tables
-- =============================================================================

-- 3-1. shared_room_reward_claims RLS
ALTER TABLE public.shared_room_reward_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_room_reward_claims FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.shared_room_reward_claims FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.shared_room_reward_claims TO authenticated;

DROP POLICY IF EXISTS "shared_room_reward_claims_select_member" ON public.shared_room_reward_claims;
CREATE POLICY "shared_room_reward_claims_select_member"
  ON public.shared_room_reward_claims
  FOR SELECT
  TO authenticated
  USING (public.is_shared_room_member(room_id) OR public.is_shared_room_host(room_id));

-- 3-2. shared_room_layout_locks RLS
ALTER TABLE public.shared_room_layout_locks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_room_layout_locks FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.shared_room_layout_locks FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.shared_room_layout_locks TO authenticated;

DROP POLICY IF EXISTS "shared_room_layout_locks_select_member" ON public.shared_room_layout_locks;
CREATE POLICY "shared_room_layout_locks_select_member"
  ON public.shared_room_layout_locks
  FOR SELECT
  TO authenticated
  USING (public.is_shared_room_member(room_id) OR public.is_shared_room_host(room_id));

-- 3-3. shared_room_activity_logs RLS
ALTER TABLE public.shared_room_activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_room_activity_logs FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.shared_room_activity_logs FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.shared_room_activity_logs TO authenticated;

DROP POLICY IF EXISTS "shared_room_activity_logs_select_member" ON public.shared_room_activity_logs;
CREATE POLICY "shared_room_activity_logs_select_member"
  ON public.shared_room_activity_logs
  FOR SELECT
  TO authenticated
  USING (public.is_shared_room_member(room_id) OR public.is_shared_room_host(room_id));

-- Keep existing chat messages permanent (no UPDATE or DELETE allowed by clients)
REVOKE UPDATE, DELETE ON TABLE public.shared_room_messages FROM authenticated;
DROP POLICY IF EXISTS "shared_room_messages_delete_author" ON public.shared_room_messages;

-- =============================================================================
-- 4. Protective BEFORE UPDATE Triggers on shared_rooms, shared_room_members, shared_room_diaries
-- =============================================================================

-- 4-1. Guard shared_rooms against direct client tampering or level downgrade/skipping
CREATE OR REPLACE FUNCTION public.guard_shared_rooms_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_trusted boolean;
  v_can_decorate boolean;
BEGIN
  NEW.updated_at := now();

  IF NEW.id <> OLD.id OR NEW.code <> OLD.code OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Cannot modify immutable shared room fields (id, code, created_at).'
      USING ERRCODE = '42501';
  END IF;

  -- Never allow room level to decrease or skip levels
  IF NEW.level < OLD.level OR NEW.level > OLD.level + 1 THEN
    RAISE EXCEPTION 'Shared room level can only expand sequentially (1 -> 2 -> 3).'
      USING ERRCODE = '22023';
  END IF;

  v_trusted := coalesce(current_setting('app.shared_room_rpc', true), '') = '1';
  v_uid := auth.uid();

  IF NOT v_trusted AND v_uid IS NOT NULL THEN
    -- Direct client UPDATEs cannot alter host_id
    IF NEW.host_id <> OLD.host_id THEN
      RAISE EXCEPTION 'Host transfer must be performed via transfer_shared_room_host RPC.'
        USING ERRCODE = '42501';
    END IF;

    -- Direct client UPDATEs cannot rename room unless caller is host
    IF NEW.name <> OLD.name AND OLD.host_id <> v_uid THEN
      RAISE EXCEPTION 'Only the room host can rename the shared room.'
        USING ERRCODE = '42501';
    END IF;

    -- Direct client UPDATEs cannot expand level unless caller is host
    IF NEW.level <> OLD.level AND OLD.host_id <> v_uid THEN
      RAISE EXCEPTION 'Only the room host can expand the shared room.'
        USING ERRCODE = '42501';
    END IF;

    -- Direct client UPDATEs cannot alter placements or color unless caller has decorate permission
    IF (NEW.placements IS DISTINCT FROM OLD.placements OR NEW.color IS DISTINCT FROM OLD.color) THEN
      SELECT (OLD.host_id = v_uid OR coalesce(m.can_decorate, false))
      INTO v_can_decorate
      FROM public.shared_room_members AS m
      WHERE m.room_id = OLD.id
        AND m.user_id = v_uid;

      IF NOT coalesce(v_can_decorate, OLD.host_id = v_uid) THEN
        RAISE EXCEPTION 'Decorate permission required to modify room placements or color.'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_shared_rooms_update() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_shared_rooms_update() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.guard_shared_rooms_update() TO authenticated;

DROP TRIGGER IF EXISTS trg_guard_shared_rooms_update ON public.shared_rooms;
CREATE TRIGGER trg_guard_shared_rooms_update
  BEFORE UPDATE ON public.shared_rooms
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_shared_rooms_update();

-- 4-2. Guard shared_room_members so non-host members cannot self-escalate can_decorate / can_purchase
CREATE OR REPLACE FUNCTION public.guard_shared_room_members_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_trusted boolean;
BEGIN
  NEW.updated_at := now();
  v_trusted := coalesce(current_setting('app.shared_room_rpc', true), '') = '1';
  v_uid := auth.uid();

  IF NOT v_trusted AND v_uid IS NOT NULL THEN
    IF (NEW.can_decorate IS DISTINCT FROM OLD.can_decorate OR NEW.can_purchase IS DISTINCT FROM OLD.can_purchase)
       AND NOT public.is_shared_room_host(OLD.room_id) THEN
      RAISE EXCEPTION 'Only the room host can change member permissions.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_shared_room_members_update() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_shared_room_members_update() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.guard_shared_room_members_update() TO authenticated;

DROP TRIGGER IF EXISTS trg_guard_shared_room_members_update ON public.shared_room_members;
CREATE TRIGGER trg_guard_shared_room_members_update
  BEFORE UPDATE ON public.shared_room_members
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_shared_room_members_update();

-- 4-3. Guard shared_room_diaries so only KST today's diaries can be edited or deleted
CREATE OR REPLACE FUNCTION public.guard_shared_room_diaries_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_kst_today text;
BEGIN
  v_kst_today := to_char( timezone('Asia/Seoul', now()), 'YYYY-MM-DD' );

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id <> OLD.id OR NEW.room_id <> OLD.room_id OR NEW.author_id <> OLD.author_id OR NEW.date <> OLD.date OR NEW.created_at <> OLD.created_at THEN
      RAISE EXCEPTION 'Cannot modify immutable shared diary fields.'
        USING ERRCODE = '42501';
    END IF;
    IF OLD.date <> v_kst_today THEN
      RAISE EXCEPTION 'Past shared diaries cannot be edited (KST today only).'
        USING ERRCODE = '42501';
    END IF;
    NEW.updated_at := now();
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF OLD.date <> v_kst_today THEN
      RAISE EXCEPTION 'Past shared diaries cannot be deleted (KST today only).'
        USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  RETURN NEW;
END;
$$;

ALTER FUNCTION public.guard_shared_room_diaries_write() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_shared_room_diaries_write() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.guard_shared_room_diaries_write() TO authenticated;

DROP TRIGGER IF EXISTS trg_guard_shared_room_diaries_write ON public.shared_room_diaries;
CREATE TRIGGER trg_guard_shared_room_diaries_write
  BEFORE UPDATE OR DELETE ON public.shared_room_diaries
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_shared_room_diaries_write();

-- =============================================================================
-- 5. Enable Supabase Realtime Publication on Shared-Room Tables
-- =============================================================================
ALTER TABLE public.shared_rooms REPLICA IDENTITY FULL;
ALTER TABLE public.shared_room_members REPLICA IDENTITY FULL;
ALTER TABLE public.shared_room_diaries REPLICA IDENTITY FULL;
ALTER TABLE public.shared_room_comments REPLICA IDENTITY FULL;
ALTER TABLE public.shared_room_activity_logs REPLICA IDENTITY FULL;
ALTER TABLE public.shared_room_layout_locks REPLICA IDENTITY FULL;

DO $$
DECLARE
  v_tbl text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;

  FOREACH v_tbl IN ARRAY ARRAY[
    'shared_rooms',
    'shared_room_members',
    'shared_room_diaries',
    'shared_room_comments',
    'shared_room_messages',
    'shared_room_activity_logs',
    'shared_room_layout_locks'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = v_tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
    END IF;
  END LOOP;
END;
$$;

-- =============================================================================
-- 6. Server-Authoritative Shared-Room RPC Functions (SECURITY DEFINER)
-- =============================================================================

-- 6-1. preview_shared_room_by_code: returns room preview (roomId, name, code, memberCount, maxMembers, alreadyMember)
CREATE OR REPLACE FUNCTION public.preview_shared_room_by_code(invite_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_code text;
  v_room public.shared_rooms%ROWTYPE;
  v_count integer;
  v_already boolean;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  v_code := upper(btrim(coalesce(invite_code, '')));
  IF v_code !~ '^[A-Z0-9]{6}$' THEN
    RAISE EXCEPTION 'Invalid invite code format.'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
  INTO v_room
  FROM public.shared_rooms AS r
  WHERE r.code = v_code
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT count(*)::integer
  INTO v_count
  FROM public.shared_room_members AS m
  WHERE m.room_id = v_room.id;

  SELECT EXISTS (
    SELECT 1
    FROM public.shared_room_members AS m
    WHERE m.room_id = v_room.id
      AND m.user_id = v_uid
  )
  INTO v_already;

  RETURN jsonb_build_object(
    'roomId', v_room.id,
    'name', v_room.name,
    'code', v_room.code,
    'memberCount', v_count,
    'maxMembers', 4,
    'alreadyMember', v_already
  );
END;
$$;

ALTER FUNCTION public.preview_shared_room_by_code(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.preview_shared_room_by_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.preview_shared_room_by_code(text) TO authenticated;

-- 6-2. join_shared_room_by_code: enforces max 4 members with FOR UPDATE row lock
CREATE OR REPLACE FUNCTION public.join_shared_room_by_code(invite_code text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_code text;
  v_room public.shared_rooms%ROWTYPE;
  v_already boolean;
  v_count integer;
  v_nickname text;
  v_colors text[] := ARRAY['#ffb7c5', '#d9cdf3', '#ffe39a', '#bfe8f5'];
  v_color text;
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

  PERFORM set_config('app.shared_room_rpc', '1', true);

  SELECT *
  INTO v_room
  FROM public.shared_rooms AS r
  WHERE r.code = v_code
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.shared_room_members AS m
    WHERE m.room_id = v_room.id
      AND m.user_id = v_uid
  )
  INTO v_already;

  IF v_already THEN
    RETURN v_room.id;
  END IF;

  SELECT count(*)::integer
  INTO v_count
  FROM public.shared_room_members AS m
  WHERE m.room_id = v_room.id;

  IF v_count >= 4 THEN
    RAISE EXCEPTION 'Shared room is full (max 4 members).'
      USING ERRCODE = '22023';
  END IF;

  SELECT coalesce(nullif(btrim(p.nickname), ''), '친구')
  INTO v_nickname
  FROM public.profiles AS p
  WHERE p.id = v_uid;

  v_nickname := coalesce(v_nickname, '친구');
  v_color := v_colors[(v_count % 4) + 1];

  INSERT INTO public.shared_room_members (
    room_id,
    user_id,
    display_name,
    color,
    x,
    z,
    can_decorate,
    can_purchase,
    joined_at
  )
  VALUES (
    v_room.id,
    v_uid,
    v_nickname,
    v_color,
    0,
    1.5,
    false,
    false,
    now()
  )
  ON CONFLICT (room_id, user_id) DO UPDATE
  SET
    display_name = EXCLUDED.display_name,
    can_decorate = false,
    can_purchase = false,
    joined_at = now();

  INSERT INTO public.shared_room_activity_logs (
    room_id,
    actor_user_id,
    actor_name,
    event_type,
    payload
  )
  VALUES (
    v_room.id,
    v_uid,
    v_nickname,
    'join',
    jsonb_build_object('memberCount', v_count + 1)
  );

  RETURN v_room.id;
END;
$$;

ALTER FUNCTION public.join_shared_room_by_code(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.join_shared_room_by_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_shared_room_by_code(text) TO authenticated;

-- 6-3. leave_shared_room: blocks host leaving if other members remain; deletes room if host is sole member
CREATE OR REPLACE FUNCTION public.leave_shared_room(p_room_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_room public.shared_rooms%ROWTYPE;
  v_member public.shared_room_members%ROWTYPE;
  v_count integer;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  PERFORM set_config('app.shared_room_rpc', '1', true);

  SELECT *
  INTO v_room
  FROM public.shared_rooms AS r
  WHERE r.id = p_room_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Shared room not found.'
      USING ERRCODE = 'P0002';
  END IF;

  SELECT *
  INTO v_member
  FROM public.shared_room_members AS m
  WHERE m.room_id = p_room_id
    AND m.user_id = v_uid;

  IF NOT FOUND AND v_room.host_id <> v_uid THEN
    RAISE EXCEPTION 'Not a member of this shared room.'
      USING ERRCODE = '42501';
  END IF;

  SELECT count(*)::integer
  INTO v_count
  FROM public.shared_room_members AS m
  WHERE m.room_id = p_room_id;

  IF v_room.host_id = v_uid THEN
    IF v_count > 1 THEN
      RAISE EXCEPTION 'Host must transfer host role before leaving when other members remain.'
        USING ERRCODE = '22023';
    END IF;

    DELETE FROM public.shared_rooms
    WHERE id = p_room_id;

    RETURN jsonb_build_object(
      'roomId', p_room_id,
      'deletedRoom', true
    );
  END IF;

  -- Release edit lock if held by the leaving member
  DELETE FROM public.shared_room_layout_locks
  WHERE room_id = p_room_id
    AND editor_user_id = v_uid;

  DELETE FROM public.shared_room_members
  WHERE room_id = p_room_id
    AND user_id = v_uid;

  INSERT INTO public.shared_room_activity_logs (
    room_id,
    actor_user_id,
    actor_name,
    event_type,
    payload
  )
  VALUES (
    p_room_id,
    v_uid,
    coalesce(v_member.display_name, '친구'),
    'leave',
    jsonb_build_object('remainingCount', greatest(0, v_count - 1))
  );

  RETURN jsonb_build_object(
    'roomId', p_room_id,
    'deletedRoom', false
  );
END;
$$;

ALTER FUNCTION public.leave_shared_room(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.leave_shared_room(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_shared_room(uuid) TO authenticated;

-- 6-4. transfer_shared_room_host: immediate atomic host transfer; previous host retains can_decorate = true
CREATE OR REPLACE FUNCTION public.transfer_shared_room_host(
  p_room_id uuid,
  p_new_host_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_room public.shared_rooms%ROWTYPE;
  v_old_host_name text;
  v_new_host_member public.shared_room_members%ROWTYPE;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_new_host_id IS NULL OR p_new_host_id = v_uid THEN
    RAISE EXCEPTION 'New host must be another member of the shared room.'
      USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('app.shared_room_rpc', '1', true);

  SELECT *
  INTO v_room
  FROM public.shared_rooms AS r
  WHERE r.id = p_room_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Shared room not found.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_room.host_id <> v_uid THEN
    RAISE EXCEPTION 'Only the room host can transfer host authority.'
      USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_new_host_member
  FROM public.shared_room_members AS m
  WHERE m.room_id = p_room_id
    AND m.user_id = p_new_host_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target user is not a member of this shared room.'
      USING ERRCODE = '22023';
  END IF;

  SELECT coalesce(m.display_name, '방장')
  INTO v_old_host_name
  FROM public.shared_room_members AS m
  WHERE m.room_id = p_room_id
    AND m.user_id = v_uid;

  UPDATE public.shared_rooms
  SET host_id = p_new_host_id
  WHERE id = p_room_id;

  -- Previous host retains decorate permission (purchase is host-only)
  UPDATE public.shared_room_members
  SET
    can_decorate = true,
    can_purchase = false
  WHERE room_id = p_room_id
    AND user_id = v_uid;

  -- New host gets full permissions
  UPDATE public.shared_room_members
  SET
    can_decorate = true,
    can_purchase = true
  WHERE room_id = p_room_id
    AND user_id = p_new_host_id;

  INSERT INTO public.shared_room_activity_logs (
    room_id,
    actor_user_id,
    actor_name,
    event_type,
    payload
  )
  VALUES (
    p_room_id,
    v_uid,
    coalesce(v_old_host_name, '방장'),
    'transfer_host',
    jsonb_build_object(
      'previousHostId', v_uid,
      'newHostId', p_new_host_id,
      'newHostName', v_new_host_member.display_name
    )
  );

  RETURN jsonb_build_object(
    'roomId', p_room_id,
    'previousHostId', v_uid,
    'newHostId', p_new_host_id,
    'newHostName', v_new_host_member.display_name
  );
END;
$$;

ALTER FUNCTION public.transfer_shared_room_host(uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.transfer_shared_room_host(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_shared_room_host(uuid, uuid) TO authenticated;

-- 6-5. update_shared_room_member_permissions: host-only decorate permission toggle + lock release if revoked
CREATE OR REPLACE FUNCTION public.update_shared_room_member_permissions(
  p_room_id uuid,
  p_target_user_id uuid,
  p_can_decorate boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_room public.shared_rooms%ROWTYPE;
  v_target public.shared_room_members%ROWTYPE;
  v_host_name text;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  PERFORM set_config('app.shared_room_rpc', '1', true);

  SELECT *
  INTO v_room
  FROM public.shared_rooms AS r
  WHERE r.id = p_room_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Shared room not found.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_room.host_id <> v_uid THEN
    RAISE EXCEPTION 'Only the room host can manage member permissions.'
      USING ERRCODE = '42501';
  END IF;

  IF p_target_user_id = v_room.host_id THEN
    RAISE EXCEPTION 'Host always has decorate permission.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.shared_room_members
  SET can_decorate = coalesce(p_can_decorate, false)
  WHERE room_id = p_room_id
    AND user_id = p_target_user_id
  RETURNING * INTO v_target;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target member not found.'
      USING ERRCODE = 'P0002';
  END IF;

  IF NOT coalesce(p_can_decorate, false) THEN
    DELETE FROM public.shared_room_layout_locks
    WHERE room_id = p_room_id
      AND editor_user_id = p_target_user_id;
  END IF;

  SELECT coalesce(m.display_name, '방장')
  INTO v_host_name
  FROM public.shared_room_members AS m
  WHERE m.room_id = p_room_id
    AND m.user_id = v_uid;

  INSERT INTO public.shared_room_activity_logs (
    room_id,
    actor_user_id,
    actor_name,
    event_type,
    payload
  )
  VALUES (
    p_room_id,
    v_uid,
    coalesce(v_host_name, '방장'),
    'permission',
    jsonb_build_object(
      'targetUserId', p_target_user_id,
      'targetName', v_target.display_name,
      'canDecorate', v_target.can_decorate
    )
  );

  RETURN jsonb_build_object(
    'roomId', p_room_id,
    'targetUserId', p_target_user_id,
    'canDecorate', v_target.can_decorate
  );
END;
$$;

ALTER FUNCTION public.update_shared_room_member_permissions(uuid, uuid, boolean) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.update_shared_room_member_permissions(uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_shared_room_member_permissions(uuid, uuid, boolean) TO authenticated;

-- 6-6. expand_shared_room_level: host-only free sequential expansion (Lv.1 -> 2 [>=3 members] -> 3 [>=4 members])
CREATE OR REPLACE FUNCTION public.expand_shared_room_level(p_room_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_room public.shared_rooms%ROWTYPE;
  v_member_count integer;
  v_next_level smallint;
  v_need integer;
  v_host_name text;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  PERFORM set_config('app.shared_room_rpc', '1', true);

  SELECT *
  INTO v_room
  FROM public.shared_rooms AS r
  WHERE r.id = p_room_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Shared room not found.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_room.host_id <> v_uid THEN
    RAISE EXCEPTION 'Only the room host can expand the shared room.'
      USING ERRCODE = '42501';
  END IF;

  IF v_room.level >= 3 THEN
    RAISE EXCEPTION 'Shared room is already at maximum level (Lv.3).'
      USING ERRCODE = '22023';
  END IF;

  v_next_level := v_room.level + 1;
  v_need := CASE WHEN v_next_level = 2 THEN 3 ELSE 4 END;

  SELECT count(*)::integer
  INTO v_member_count
  FROM public.shared_room_members AS m
  WHERE m.room_id = p_room_id;

  IF v_member_count < v_need THEN
    RAISE EXCEPTION 'Not enough members to expand to Lv.% (need % members, current %).',
      v_next_level, v_need, v_member_count
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.shared_rooms
  SET level = v_next_level
  WHERE id = p_room_id
  RETURNING * INTO v_room;

  SELECT coalesce(m.display_name, '방장')
  INTO v_host_name
  FROM public.shared_room_members AS m
  WHERE m.room_id = p_room_id
    AND m.user_id = v_uid;

  INSERT INTO public.shared_room_activity_logs (
    room_id,
    actor_user_id,
    actor_name,
    event_type,
    payload
  )
  VALUES (
    p_room_id,
    v_uid,
    coalesce(v_host_name, '방장'),
    'expand_level',
    jsonb_build_object('level', v_next_level)
  );

  RETURN jsonb_build_object(
    'roomId', p_room_id,
    'level', v_next_level
  );
END;
$$;

ALTER FUNCTION public.expand_shared_room_level(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.expand_shared_room_level(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.expand_shared_room_level(uuid) TO authenticated;

-- 6-7. manage_shared_room: host-only 'rename' (1..20 chars) or 'delete' (exact room name confirmation)
CREATE OR REPLACE FUNCTION public.manage_shared_room(
  p_room_id uuid,
  p_action text,
  p_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_room public.shared_rooms%ROWTYPE;
  v_action text;
  v_trimmed text;
  v_host_name text;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  PERFORM set_config('app.shared_room_rpc', '1', true);

  SELECT *
  INTO v_room
  FROM public.shared_rooms AS r
  WHERE r.id = p_room_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Shared room not found.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_room.host_id <> v_uid THEN
    RAISE EXCEPTION 'Only the room host can manage the shared room.'
      USING ERRCODE = '42501';
  END IF;

  v_action := lower(btrim(coalesce(p_action, '')));
  v_trimmed := btrim(coalesce(p_name, ''));

  IF v_action = 'rename' THEN
    IF char_length(v_trimmed) < 1 OR char_length(v_trimmed) > 20 THEN
      RAISE EXCEPTION 'Shared room name must be between 1 and 20 characters.'
        USING ERRCODE = '22023';
    END IF;

    UPDATE public.shared_rooms
    SET name = v_trimmed
    WHERE id = p_room_id
    RETURNING * INTO v_room;

    SELECT coalesce(m.display_name, '방장')
    INTO v_host_name
    FROM public.shared_room_members AS m
    WHERE m.room_id = p_room_id
      AND m.user_id = v_uid;

    INSERT INTO public.shared_room_activity_logs (
      room_id,
      actor_user_id,
      actor_name,
      event_type,
      payload
    )
    VALUES (
      p_room_id,
      v_uid,
      coalesce(v_host_name, '방장'),
      'rename_room',
      jsonb_build_object('name', v_trimmed)
    );

    RETURN jsonb_build_object(
      'roomId', p_room_id,
      'action', 'rename',
      'name', v_room.name
    );
  ELSIF v_action = 'delete' THEN
    IF v_trimmed <> v_room.name THEN
      RAISE EXCEPTION 'Room name confirmation does not match.'
        USING ERRCODE = '22023';
    END IF;

    DELETE FROM public.shared_rooms
    WHERE id = p_room_id;

    RETURN jsonb_build_object(
      'roomId', p_room_id,
      'action', 'delete',
      'deleted', true
    );
  ELSE
    RAISE EXCEPTION 'Invalid manage_shared_room action: %', v_action
      USING ERRCODE = '22023';
  END IF;
END;
$$;

ALTER FUNCTION public.manage_shared_room(uuid, text, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.manage_shared_room(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_shared_room(uuid, text, text) TO authenticated;

-- 6-8. claim_shared_room_attendance: atomic daily +5 shared clovers per (room_id, user_id, KST date)
CREATE OR REPLACE FUNCTION public.claim_shared_room_attendance(p_room_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_kst_today text;
  v_room public.shared_rooms%ROWTYPE;
  v_member public.shared_room_members%ROWTYPE;
  v_claim_id uuid;
  v_days jsonb;
  v_today_arr jsonb;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  PERFORM set_config('app.shared_room_rpc', '1', true);

  SELECT *
  INTO v_room
  FROM public.shared_rooms AS r
  WHERE r.id = p_room_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Shared room not found.'
      USING ERRCODE = 'P0002';
  END IF;

  SELECT *
  INTO v_member
  FROM public.shared_room_members AS m
  WHERE m.room_id = p_room_id
    AND m.user_id = v_uid;

  IF NOT FOUND AND v_room.host_id <> v_uid THEN
    RAISE EXCEPTION 'Only shared room members can claim attendance.'
      USING ERRCODE = '42501';
  END IF;

  v_kst_today := to_char( timezone('Asia/Seoul', now()), 'YYYY-MM-DD' );

  INSERT INTO public.shared_room_reward_claims (
    room_id,
    user_id,
    reward_type,
    reward_date,
    amount
  )
  VALUES (
    p_room_id,
    v_uid,
    'attendance',
    v_kst_today,
    5
  )
  ON CONFLICT (room_id, user_id, reward_type, reward_date) DO NOTHING
  RETURNING id INTO v_claim_id;

  -- Record observed member presence for today in member_days
  v_days := CASE WHEN jsonb_typeof(v_room.member_days) = 'object' THEN v_room.member_days ELSE '{}'::jsonb END;
  v_today_arr := CASE WHEN jsonb_typeof(v_days -> v_kst_today) = 'array' THEN v_days -> v_kst_today ELSE '[]'::jsonb END;
  IF NOT (v_today_arr @> to_jsonb(v_uid::text)) THEN
    v_today_arr := v_today_arr || to_jsonb(v_uid::text);
    v_days := jsonb_set(v_days, ARRAY[v_kst_today], v_today_arr, true);
  END IF;

  IF v_claim_id IS NOT NULL THEN
    UPDATE public.shared_rooms
    SET
      clovers = clovers + 5,
      member_days = v_days
    WHERE id = p_room_id
    RETURNING * INTO v_room;

    INSERT INTO public.shared_room_activity_logs (
      room_id,
      actor_user_id,
      actor_name,
      event_type,
      payload,
      idempotency_key
    )
    VALUES (
      p_room_id,
      v_uid,
      coalesce(v_member.display_name, '멤버'),
      'attendance',
      jsonb_build_object('date', v_kst_today, 'amount', 5, 'clovers', v_room.clovers),
      format('attendance:%s:%s:%s', p_room_id, v_uid, v_kst_today)
    )
    ON CONFLICT (idempotency_key) DO NOTHING;

    RETURN jsonb_build_object(
      'roomId', p_room_id,
      'date', v_kst_today,
      'granted', true,
      'amount', 5,
      'clovers', v_room.clovers
    );
  ELSE
    IF v_days IS DISTINCT FROM v_room.member_days THEN
      UPDATE public.shared_rooms
      SET member_days = v_days
      WHERE id = p_room_id
      RETURNING * INTO v_room;
    END IF;

    RETURN jsonb_build_object(
      'roomId', p_room_id,
      'date', v_kst_today,
      'granted', false,
      'amount', 0,
      'clovers', v_room.clovers
    );
  END IF;
END;
$$;

ALTER FUNCTION public.claim_shared_room_attendance(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.claim_shared_room_attendance(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_shared_room_attendance(uuid) TO authenticated;

-- 6-9. create_shared_room_diary: plain-text (1..500 chars, no AI analysis) + daily first-diary +10 clovers
CREATE OR REPLACE FUNCTION public.create_shared_room_diary(
  p_room_id uuid,
  p_text text,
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
  v_trimmed text;
  v_room public.shared_rooms%ROWTYPE;
  v_member public.shared_room_members%ROWTYPE;
  v_author_name text;
  v_claim_id uuid;
  v_first_of_day boolean;
  v_earned integer := 0;
  v_diary public.shared_room_diaries%ROWTYPE;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  v_trimmed := btrim(coalesce(p_text, ''));
  IF char_length(v_trimmed) < 1 OR char_length(v_trimmed) > 500 THEN
    RAISE EXCEPTION 'Shared diary text must be between 1 and 500 characters.'
      USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('app.shared_room_rpc', '1', true);

  SELECT *
  INTO v_room
  FROM public.shared_rooms AS r
  WHERE r.id = p_room_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Shared room not found.'
      USING ERRCODE = 'P0002';
  END IF;

  SELECT *
  INTO v_member
  FROM public.shared_room_members AS m
  WHERE m.room_id = p_room_id
    AND m.user_id = v_uid;

  IF NOT FOUND AND v_room.host_id <> v_uid THEN
    RAISE EXCEPTION 'Only shared room members can write a shared diary.'
      USING ERRCODE = '42501';
  END IF;

  v_author_name := coalesce(nullif(btrim(v_member.display_name), ''), '나');
  v_kst_today := to_char( timezone('Asia/Seoul', now()), 'YYYY-MM-DD' );

  INSERT INTO public.shared_room_reward_claims (
    room_id,
    user_id,
    reward_type,
    reward_date,
    amount
  )
  VALUES (
    p_room_id,
    v_uid,
    'first_diary',
    v_kst_today,
    10
  )
  ON CONFLICT (room_id, user_id, reward_type, reward_date) DO NOTHING
  RETURNING id INTO v_claim_id;

  v_first_of_day := v_claim_id IS NOT NULL;

  INSERT INTO public.shared_room_diaries (
    id,
    room_id,
    author_id,
    author_name,
    date,
    text,
    first_of_day
  )
  VALUES (
    coalesce(p_id, gen_random_uuid()),
    p_room_id,
    v_uid,
    v_author_name,
    v_kst_today,
    v_trimmed,
    v_first_of_day
  )
  RETURNING * INTO v_diary;

  IF v_first_of_day THEN
    v_earned := 10;
    UPDATE public.shared_rooms
    SET clovers = clovers + 10
    WHERE id = p_room_id
    RETURNING * INTO v_room;

    INSERT INTO public.shared_room_activity_logs (
      room_id,
      actor_user_id,
      actor_name,
      event_type,
      payload,
      idempotency_key
    )
    VALUES (
      p_room_id,
      v_uid,
      v_author_name,
      'first_diary',
      jsonb_build_object(
        'diaryId', v_diary.id,
        'date', v_kst_today,
        'amount', 10,
        'clovers', v_room.clovers
      ),
      format('first_diary:%s:%s:%s', p_room_id, v_uid, v_kst_today)
    )
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  RETURN jsonb_build_object(
    'diary', to_jsonb(v_diary),
    'firstOfDay', v_first_of_day,
    'earned', v_earned,
    'clovers', v_room.clovers
  );
END;
$$;

ALTER FUNCTION public.create_shared_room_diary(uuid, text, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.create_shared_room_diary(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_shared_room_diary(uuid, text, uuid) TO authenticated;

-- 6-10. delete_shared_room_diary: author-only, KST today-only delete (cascades comments, preserves reward claim)
CREATE OR REPLACE FUNCTION public.delete_shared_room_diary(p_diary_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_kst_today text;
  v_diary public.shared_room_diaries%ROWTYPE;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  PERFORM set_config('app.shared_room_rpc', '1', true);

  SELECT *
  INTO v_diary
  FROM public.shared_room_diaries AS d
  WHERE d.id = p_diary_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Shared diary not found.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_diary.author_id <> v_uid THEN
    RAISE EXCEPTION 'Only the author can delete this shared diary.'
      USING ERRCODE = '42501';
  END IF;

  v_kst_today := to_char( timezone('Asia/Seoul', now()), 'YYYY-MM-DD' );
  IF v_diary.date <> v_kst_today THEN
    RAISE EXCEPTION 'Only shared diaries written today (KST) can be deleted.'
      USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.shared_room_diaries
  WHERE id = p_diary_id;

  RETURN jsonb_build_object(
    'diaryId', p_diary_id,
    'roomId', v_diary.room_id,
    'deleted', true
  );
END;
$$;

ALTER FUNCTION public.delete_shared_room_diary(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.delete_shared_room_diary(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_shared_room_diary(uuid) TO authenticated;

-- 6-11. purchase_shared_room_furniture: host-only purchase from the 16 shared-room shop items
CREATE OR REPLACE FUNCTION public.purchase_shared_room_furniture(
  p_room_id uuid,
  p_furniture_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_room public.shared_rooms%ROWTYPE;
  v_fid text;
  v_price integer;
  v_name text;
  v_host_name text;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  v_fid := lower(btrim(coalesce(p_furniture_id, '')));

  SELECT item.price, item.item_name
  INTO v_price, v_name
  FROM (
    VALUES
      ('trampoline', 130, '트램펄린'),
      ('rockinghorse', 100, '흔들목마'),
      ('jukebox', 70, '주크박스'),
      ('clawmachine', 90, '인형뽑기 기계'),
      ('arcademachine', 80, '아케이드 게임기'),
      ('ballpit', 150, '볼풀장'),
      ('swing', 120, '그네'),
      ('sharedtv', 80, '대형 TV + TV장'),
      ('photobooth', 70, '포토부스'),
      ('campingtent', 70, '캠핑 텐트'),
      ('boardgametable', 60, '보드게임 테이블'),
      ('cottoncandy', 40, '솜사탕 가게'),
      ('popcorn', 30, '팝콘 기계'),
      ('neonsign', 20, '네온사인 조명'),
      ('minifountain', 40, '미니 분수'),
      ('balloonarch', 30, '풍선 아치')
  ) AS item(id, price, item_name)
  WHERE item.id = v_fid;

  IF v_price IS NULL THEN
    RAISE EXCEPTION 'Invalid shared room shop furniture ID: %', v_fid
      USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('app.shared_room_rpc', '1', true);

  SELECT *
  INTO v_room
  FROM public.shared_rooms AS r
  WHERE r.id = p_room_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Shared room not found.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_room.host_id <> v_uid THEN
    RAISE EXCEPTION 'Only the room host can purchase shared room furniture.'
      USING ERRCODE = '42501';
  END IF;

  IF v_fid = ANY(coalesce(v_room.owned_furniture, ARRAY[]::text[])) THEN
    RAISE EXCEPTION 'Furniture already owned in this shared room.'
      USING ERRCODE = '23505';
  END IF;

  IF v_room.clovers < v_price THEN
    RAISE EXCEPTION 'Insufficient shared room clovers (need %, have %).', v_price, v_room.clovers
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.shared_rooms
  SET
    clovers = clovers - v_price,
    owned_furniture = array_append(coalesce(owned_furniture, ARRAY[]::text[]), v_fid)
  WHERE id = p_room_id
  RETURNING * INTO v_room;

  SELECT coalesce(m.display_name, '방장')
  INTO v_host_name
  FROM public.shared_room_members AS m
  WHERE m.room_id = p_room_id
    AND m.user_id = v_uid;

  INSERT INTO public.shared_room_activity_logs (
    room_id,
    actor_user_id,
    actor_name,
    event_type,
    payload
  )
  VALUES (
    p_room_id,
    v_uid,
    coalesce(v_host_name, '방장'),
    'purchase',
    jsonb_build_object(
      'furnitureId', v_fid,
      'furnitureName', v_name,
      'price', v_price,
      'clovers', v_room.clovers
    )
  );

  RETURN jsonb_build_object(
    'roomId', p_room_id,
    'furnitureId', v_fid,
    'furnitureName', v_name,
    'spentClovers', v_price,
    'clovers', v_room.clovers,
    'ownedFurniture', to_jsonb(v_room.owned_furniture)
  );
END;
$$;

ALTER FUNCTION public.purchase_shared_room_furniture(uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.purchase_shared_room_furniture(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.purchase_shared_room_furniture(uuid, text) TO authenticated;

-- 6-12. acquire_shared_room_edit_lock: 60s TTL single-editor lock for decorate-permitted members
CREATE OR REPLACE FUNCTION public.acquire_shared_room_edit_lock(p_room_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_room public.shared_rooms%ROWTYPE;
  v_member public.shared_room_members%ROWTYPE;
  v_lock public.shared_room_layout_locks%ROWTYPE;
  v_editor_name text;
  v_new_token uuid;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  PERFORM set_config('app.shared_room_rpc', '1', true);

  SELECT *
  INTO v_room
  FROM public.shared_rooms AS r
  WHERE r.id = p_room_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Shared room not found.'
      USING ERRCODE = 'P0002';
  END IF;

  SELECT *
  INTO v_member
  FROM public.shared_room_members AS m
  WHERE m.room_id = p_room_id
    AND m.user_id = v_uid;

  IF v_room.host_id <> v_uid AND NOT coalesce(v_member.can_decorate, false) THEN
    RAISE EXCEPTION 'Decorate permission required to edit shared room furniture.'
      USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_lock
  FROM public.shared_room_layout_locks AS l
  WHERE l.room_id = p_room_id
  FOR UPDATE;

  IF FOUND AND v_lock.editor_user_id IS NOT NULL AND v_lock.editor_user_id <> v_uid AND v_lock.expires_at > now() THEN
    SELECT coalesce(m.display_name, '다른 멤버')
    INTO v_editor_name
    FROM public.shared_room_members AS m
    WHERE m.room_id = p_room_id
      AND m.user_id = v_lock.editor_user_id;

    RETURN jsonb_build_object(
      'acquired', false,
      'roomId', p_room_id,
      'editorUserId', v_lock.editor_user_id,
      'editorName', coalesce(v_editor_name, '다른 멤버'),
      'expiresAt', v_lock.expires_at,
      'layoutRevision', v_room.layout_revision
    );
  END IF;

  v_new_token := gen_random_uuid();

  INSERT INTO public.shared_room_layout_locks (
    room_id,
    editor_user_id,
    lock_token,
    lock_revision,
    expires_at,
    updated_at
  )
  VALUES (
    p_room_id,
    v_uid,
    v_new_token,
    1,
    now() + interval '60 seconds',
    now()
  )
  ON CONFLICT (room_id) DO UPDATE
  SET
    editor_user_id = v_uid,
    lock_token = v_new_token,
    lock_revision = public.shared_room_layout_locks.lock_revision + 1,
    expires_at = now() + interval '60 seconds',
    updated_at = now()
  RETURNING * INTO v_lock;

  RETURN jsonb_build_object(
    'acquired', true,
    'roomId', p_room_id,
    'editorUserId', v_uid,
    'editorName', coalesce(v_member.display_name, '나'),
    'lockToken', v_lock.lock_token,
    'expiresAt', v_lock.expires_at,
    'layoutRevision', v_room.layout_revision
  );
END;
$$;

ALTER FUNCTION public.acquire_shared_room_edit_lock(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.acquire_shared_room_edit_lock(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.acquire_shared_room_edit_lock(uuid) TO authenticated;

-- 6-13. heartbeat_shared_room_edit_lock: extends active lock TTL by 60s
CREATE OR REPLACE FUNCTION public.heartbeat_shared_room_edit_lock(
  p_room_id uuid,
  p_lock_token uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_lock public.shared_room_layout_locks%ROWTYPE;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.shared_room_layout_locks
  SET
    expires_at = now() + interval '60 seconds',
    updated_at = now()
  WHERE room_id = p_room_id
    AND editor_user_id = v_uid
    AND lock_token = p_lock_token
  RETURNING * INTO v_lock;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'roomId', p_room_id
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'roomId', p_room_id,
    'expiresAt', v_lock.expires_at
  );
END;
$$;

ALTER FUNCTION public.heartbeat_shared_room_edit_lock(uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.heartbeat_shared_room_edit_lock(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.heartbeat_shared_room_edit_lock(uuid, uuid) TO authenticated;

-- 6-14. release_shared_room_edit_lock: releases active edit lock
CREATE OR REPLACE FUNCTION public.release_shared_room_edit_lock(
  p_room_id uuid,
  p_lock_token uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.shared_room_layout_locks
  WHERE room_id = p_room_id
    AND editor_user_id = v_uid
    AND (p_lock_token IS NULL OR lock_token = p_lock_token);

  RETURN jsonb_build_object(
    'released', true,
    'roomId', p_room_id
  );
END;
$$;

ALTER FUNCTION public.release_shared_room_edit_lock(uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.release_shared_room_edit_lock(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.release_shared_room_edit_lock(uuid, uuid) TO authenticated;

-- 6-15. save_shared_room_layout: validates lock_token & expected layout_revision, saves placements & color
CREATE OR REPLACE FUNCTION public.save_shared_room_layout(
  p_room_id uuid,
  p_lock_token uuid,
  p_expected_revision integer,
  p_placements jsonb,
  p_color text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_room public.shared_rooms%ROWTYPE;
  v_member public.shared_room_members%ROWTYPE;
  v_lock public.shared_room_layout_locks%ROWTYPE;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '42501';
  END IF;

  IF p_placements IS NULL OR jsonb_typeof(p_placements) <> 'array' THEN
    RAISE EXCEPTION 'Invalid placements array.'
      USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('app.shared_room_rpc', '1', true);

  SELECT *
  INTO v_room
  FROM public.shared_rooms AS r
  WHERE r.id = p_room_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Shared room not found.'
      USING ERRCODE = 'P0002';
  END IF;

  SELECT *
  INTO v_member
  FROM public.shared_room_members AS m
  WHERE m.room_id = p_room_id
    AND m.user_id = v_uid;

  IF v_room.host_id <> v_uid AND NOT coalesce(v_member.can_decorate, false) THEN
    RAISE EXCEPTION 'Decorate permission required to save shared room layout.'
      USING ERRCODE = '42501';
  END IF;

  SELECT *
  INTO v_lock
  FROM public.shared_room_layout_locks AS l
  WHERE l.room_id = p_room_id
  FOR UPDATE;

  IF FOUND
     AND v_lock.editor_user_id IS NOT NULL
     AND v_lock.editor_user_id <> v_uid
     AND v_lock.expires_at > now() THEN
    RAISE EXCEPTION 'Another member is currently editing this shared room.'
      USING ERRCODE = '42501';
  END IF;

  IF p_lock_token IS NOT NULL
     AND FOUND
     AND v_lock.editor_user_id = v_uid
     AND v_lock.lock_token <> p_lock_token THEN
    RAISE EXCEPTION 'Edit lock token mismatch.'
      USING ERRCODE = '42501';
  END IF;

  IF p_expected_revision IS NOT NULL AND v_room.layout_revision <> p_expected_revision THEN
    RAISE EXCEPTION 'Layout revision conflict (expected %, current %).',
      p_expected_revision, v_room.layout_revision
      USING ERRCODE = '40001';
  END IF;

  UPDATE public.shared_rooms
  SET
    placements = p_placements,
    color = coalesce(nullif(btrim(p_color), ''), color),
    layout_revision = layout_revision + 1
  WHERE id = p_room_id
  RETURNING * INTO v_room;

  DELETE FROM public.shared_room_layout_locks
  WHERE room_id = p_room_id
    AND editor_user_id = v_uid;

  INSERT INTO public.shared_room_activity_logs (
    room_id,
    actor_user_id,
    actor_name,
    event_type,
    payload
  )
  VALUES (
    p_room_id,
    v_uid,
    coalesce(v_member.display_name, '멤버'),
    'save_layout',
    jsonb_build_object(
      'layoutRevision', v_room.layout_revision,
      'color', v_room.color
    )
  );

  RETURN jsonb_build_object(
    'roomId', p_room_id,
    'layoutRevision', v_room.layout_revision,
    'color', v_room.color,
    'placements', v_room.placements
  );
END;
$$;

ALTER FUNCTION public.save_shared_room_layout(uuid, uuid, integer, jsonb, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.save_shared_room_layout(uuid, uuid, integer, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_shared_room_layout(uuid, uuid, integer, jsonb, text) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;

