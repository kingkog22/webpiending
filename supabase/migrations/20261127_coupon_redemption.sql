-- =============================================================================
-- Migration: Coupon Redemption Ledger & Atomic redeem_coupon RPC
-- =============================================================================
-- 1. Adds redeemed_coupons text[] column to public.user_rooms (non-destructive).
-- 2. Updates public.set_user_rooms_updated_at() trigger so redeemed_coupons is
--    monotonically preserved via UNION across concurrent/stale tab updates.
-- 3. Creates public.redeem_coupon(p_code text) SECURITY DEFINER RPC that locks
--    the user's row FOR UPDATE, verifies 'webpiending' has not yet been redeemed,
--    and atomically grants +10,000 clovers and +4 theme tickets.
-- =============================================================================

BEGIN;

-- 1. Add redeemed_coupons column to public.user_rooms if not exists
ALTER TABLE public.user_rooms
  ADD COLUMN IF NOT EXISTS redeemed_coupons text[] NOT NULL DEFAULT '{}'::text[];

COMMENT ON COLUMN public.user_rooms.redeemed_coupons IS 'Redeemed promo coupon codes (lowercase) for this user; prevents duplicate coupon redemption.';

-- 2. Monotonic Ledger Preservation Trigger on public.user_rooms UPDATE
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

-- 3. Atomic Coupon Redemption RPC (public.redeem_coupon)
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

  -- Ensure personal room row exists and acquire row-level lock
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

NOTIFY pgrst, 'reload schema';

COMMIT;

