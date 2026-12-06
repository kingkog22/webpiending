-- Shared-room shop catalog v2 (21 items totaling 1,590 clovers)
-- - Removed from active shop: minifountain (40), balloonarch (30), cottoncandy (40),
--   jukebox (70), neonsign (20), loungesofa (60)
-- - Kept 11 existing items with unchanged clover prices
-- - Added 10 new items: campfire (70), karaokebooth (80), guestboard (40),
--   kotatsu (65), minipiano (85), turntable (55), sharedfireplace (75),
--   bunnybeanbag (45), bearbeanbag (45), leafchair (50)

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
      ('clawmachine', 90, '인형뽑기 기계'),
      ('arcademachine', 80, '아케이드 게임기'),
      ('ballpit', 150, '볼풀장'),
      ('swing', 120, '그네'),
      ('sharedtv', 80, '대형 TV + TV장'),
      ('photobooth', 70, '포토부스'),
      ('campingtent', 70, '캠핑 텐트'),
      ('boardgametable', 60, '보드게임 테이블'),
      ('popcorn', 30, '팝콘 기계'),
      ('campfire', 70, '모닥불'),
      ('karaokebooth', 80, '미니 노래방 부스'),
      ('guestboard', 40, '공유 방명록 보드'),
      ('kotatsu', 65, '코타츠'),
      ('minipiano', 85, '미니 피아노'),
      ('turntable', 55, 'LP 턴테이블 + 레코드 선반'),
      ('sharedfireplace', 75, '벽난로'),
      ('bunnybeanbag', 45, '토끼 빈백 의자'),
      ('bearbeanbag', 45, '곰돌이 빈백 의자'),
      ('leafchair', 50, '잎사귀 의자')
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

