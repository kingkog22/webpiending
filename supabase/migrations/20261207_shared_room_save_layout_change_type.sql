-- =============================================================================
-- Migration: 20261207_shared_room_save_layout_change_type.sql
-- Purpose:
--   1. Align public.shared_rooms default starter free furniture columns with v2.1 policy
--      (sofa, desk, chair) for future direct inserts without altering existing room rows.
--   2. Add immutable placement-comparison helper public.are_shared_room_placements_equal(jsonb, jsonb)
--      matching frontend arePlacementsEqual(a, b) tolerance (1e-5) and optional y/on fields.
--   3. Enhance public.save_shared_room_layout to compare OLD vs NEW color and placements:
--        - 'none'       : release edit lock cleanly and emit NO save_layout activity log
--        - 'color'      : save new color and emit 1 save_layout log with changeType = 'color'
--        - 'placements' : save new placements and emit 1 save_layout log with changeType = 'placements'
--        - 'both'       : save both in one transaction and emit 1 save_layout log with changeType = 'both'
--      Preserves backward compatibility with legacy save_layout payload fields (layoutRevision, color),
--      decorate permission checks, 60s single-editor lock validation, and optimistic revision guard.
-- =============================================================================

BEGIN;

-- 1. Align default column values for newly inserted shared_rooms rows (existing rows untouched)
ALTER TABLE public.shared_rooms
  ALTER COLUMN owned_furniture SET DEFAULT ARRAY['sofa', 'desk', 'chair']::text[],
  ALTER COLUMN placements SET DEFAULT '[
    {"uid":"s-sofa","furnitureId":"sofa","x":-1.1,"z":-2.3,"rot":0},
    {"uid":"s-desk","furnitureId":"desk","x":1.5,"z":-2.2,"rot":0},
    {"uid":"s-chair","furnitureId":"chair","x":1.5,"z":-1.1,"rot":0}
  ]'::jsonb;

-- 2. Placement equality helper matching src/lib/placement.ts :: arePlacementsEqual
CREATE OR REPLACE FUNCTION public.are_shared_room_placements_equal(
  p_a jsonb,
  p_b jsonb
)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_a jsonb := coalesce(p_a, '[]'::jsonb);
  v_b jsonb := coalesce(p_b, '[]'::jsonb);
  v_len_a integer;
  v_len_b integer;
  v_mismatch_count integer;
BEGIN
  IF jsonb_typeof(v_a) <> 'array' OR jsonb_typeof(v_b) <> 'array' THEN
    RETURN v_a IS NOT DISTINCT FROM v_b;
  END IF;

  v_len_a := jsonb_array_length(v_a);
  v_len_b := jsonb_array_length(v_b);

  IF v_len_a <> v_len_b THEN
    RETURN false;
  END IF;

  IF v_len_a = 0 THEN
    RETURN true;
  END IF;

  BEGIN
    WITH norm_a AS (
      SELECT
        row_number() OVER (
          ORDER BY
            coalesce(elem->>'uid', ''),
            coalesce(elem->>'furnitureId', ''),
            coalesce((elem->>'x')::double precision, 0),
            coalesce((elem->>'z')::double precision, 0),
            coalesce((elem->>'y')::double precision, 0),
            coalesce((elem->>'rot')::double precision, 0),
            coalesce(nullif(elem->>'on', ''), '')
        ) AS rn,
        coalesce(elem->>'uid', '') AS uid,
        coalesce(elem->>'furnitureId', '') AS fid,
        coalesce((elem->>'x')::double precision, 0) AS x,
        coalesce((elem->>'y')::double precision, 0) AS y,
        coalesce((elem->>'z')::double precision, 0) AS z,
        coalesce((elem->>'rot')::double precision, 0) AS rot,
        coalesce(nullif(elem->>'on', ''), '') AS on_uid
      FROM jsonb_array_elements(v_a) AS elem
    ),
    norm_b AS (
      SELECT
        row_number() OVER (
          ORDER BY
            coalesce(elem->>'uid', ''),
            coalesce(elem->>'furnitureId', ''),
            coalesce((elem->>'x')::double precision, 0),
            coalesce((elem->>'z')::double precision, 0),
            coalesce((elem->>'y')::double precision, 0),
            coalesce((elem->>'rot')::double precision, 0),
            coalesce(nullif(elem->>'on', ''), '')
        ) AS rn,
        coalesce(elem->>'uid', '') AS uid,
        coalesce(elem->>'furnitureId', '') AS fid,
        coalesce((elem->>'x')::double precision, 0) AS x,
        coalesce((elem->>'y')::double precision, 0) AS y,
        coalesce((elem->>'z')::double precision, 0) AS z,
        coalesce((elem->>'rot')::double precision, 0) AS rot,
        coalesce(nullif(elem->>'on', ''), '') AS on_uid
      FROM jsonb_array_elements(v_b) AS elem
    )
    SELECT count(*)::integer
    INTO v_mismatch_count
    FROM norm_a AS a
    FULL OUTER JOIN norm_b AS b ON a.rn = b.rn
    WHERE a.rn IS NULL
       OR b.rn IS NULL
       OR a.uid <> b.uid
       OR a.fid <> b.fid
       OR abs(a.x - b.x) > 0.00001
       OR abs(a.y - b.y) > 0.00001
       OR abs(a.z - b.z) > 0.00001
       OR abs(a.rot - b.rot) > 0.00001
       OR a.on_uid <> b.on_uid;

    RETURN v_mismatch_count = 0;
  EXCEPTION
    WHEN OTHERS THEN
      RETURN v_a IS NOT DISTINCT FROM v_b;
  END;
END;
$$;

ALTER FUNCTION public.are_shared_room_placements_equal(jsonb, jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.are_shared_room_placements_equal(jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.are_shared_room_placements_equal(jsonb, jsonb) TO authenticated;

-- 3. Enhanced save_shared_room_layout RPC with server-side changeType classification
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
  v_old_color text;
  v_new_color text;
  v_color_changed boolean;
  v_placements_changed boolean;
  v_change_type text;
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

  v_old_color := coalesce(nullif(btrim(v_room.color), ''), 'mint');
  v_new_color := coalesce(nullif(btrim(p_color), ''), v_old_color);
  v_color_changed := (v_old_color IS DISTINCT FROM v_new_color);
  v_placements_changed := NOT public.are_shared_room_placements_equal(
    coalesce(v_room.placements, '[]'::jsonb),
    p_placements
  );

  IF v_color_changed AND v_placements_changed THEN
    v_change_type := 'both';
  ELSIF v_color_changed THEN
    v_change_type := 'color';
  ELSIF v_placements_changed THEN
    v_change_type := 'placements';
  ELSE
    v_change_type := 'none';
  END IF;

  -- Always release caller's active edit lock upon save completion
  DELETE FROM public.shared_room_layout_locks
  WHERE room_id = p_room_id
    AND editor_user_id = v_uid;

  -- When neither color nor placements changed, emit NO activity log and avoid bumping revision
  IF v_change_type = 'none' THEN
    RETURN jsonb_build_object(
      'roomId', p_room_id,
      'layoutRevision', v_room.layout_revision,
      'color', v_room.color,
      'placements', v_room.placements,
      'changeType', 'none'
    );
  END IF;

  UPDATE public.shared_rooms
  SET
    placements = CASE WHEN v_placements_changed THEN p_placements ELSE placements END,
    color = v_new_color,
    layout_revision = layout_revision + 1
  WHERE id = p_room_id
  RETURNING * INTO v_room;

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
    coalesce(v_member.display_name, CASE WHEN v_room.host_id = v_uid THEN '방장' ELSE '멤버' END),
    'save_layout',
    jsonb_build_object(
      'layoutRevision', v_room.layout_revision,
      'color', v_room.color,
      'previousColor', v_old_color,
      'changeType', v_change_type,
      'colorChanged', v_color_changed,
      'placementsChanged', v_placements_changed
    )
  );

  RETURN jsonb_build_object(
    'roomId', p_room_id,
    'layoutRevision', v_room.layout_revision,
    'color', v_room.color,
    'placements', v_room.placements,
    'changeType', v_change_type
  );
END;
$$;

ALTER FUNCTION public.save_shared_room_layout(uuid, uuid, integer, jsonb, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.save_shared_room_layout(uuid, uuid, integer, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_shared_room_layout(uuid, uuid, integer, jsonb, text) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;

