BEGIN;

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
SELECT
  r.id,
  r.host_id,
  coalesce((SELECT nullif(btrim(p.nickname), '') FROM public.profiles AS p WHERE p.id = r.host_id), '나'),
  '#ffb7c5',
  0,
  0.8,
  true,
  true
FROM public.shared_rooms AS r
ON CONFLICT (room_id, user_id) DO UPDATE
SET
  can_decorate = true,
  can_purchase = true;

DROP POLICY IF EXISTS "shared_rooms_select_member" ON public.shared_rooms;
CREATE POLICY "shared_rooms_select_member"
  ON public.shared_rooms FOR SELECT TO authenticated
  USING (host_id = auth.uid() OR public.is_shared_room_member(id));

DROP POLICY IF EXISTS "shared_rooms_insert_host" ON public.shared_rooms;
CREATE POLICY "shared_rooms_insert_host"
  ON public.shared_rooms FOR INSERT TO authenticated
  WITH CHECK (host_id = auth.uid());

DROP POLICY IF EXISTS "shared_room_members_insert_host" ON public.shared_room_members;
CREATE POLICY "shared_room_members_insert_host"
  ON public.shared_room_members FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.is_shared_room_host(room_id));

DROP POLICY IF EXISTS "shared_room_members_update_self_or_host" ON public.shared_room_members;
CREATE POLICY "shared_room_members_update_self_or_host"
  ON public.shared_room_members FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_shared_room_host(room_id))
  WITH CHECK (user_id = auth.uid() OR public.is_shared_room_host(room_id));

NOTIFY pgrst, 'reload schema';

COMMIT;

