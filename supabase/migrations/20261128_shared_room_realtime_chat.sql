BEGIN;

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

ALTER TABLE public.shared_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_rooms FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.shared_rooms FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.shared_rooms TO authenticated;

DROP POLICY IF EXISTS "shared_rooms_select_member" ON public.shared_rooms;
CREATE POLICY "shared_rooms_select_member"
  ON public.shared_rooms FOR SELECT TO authenticated
  USING (host_id = auth.uid() OR public.is_shared_room_member(id));

DROP POLICY IF EXISTS "shared_rooms_insert_host" ON public.shared_rooms;
CREATE POLICY "shared_rooms_insert_host"
  ON public.shared_rooms FOR INSERT TO authenticated
  WITH CHECK (host_id = auth.uid());

DROP POLICY IF EXISTS "shared_rooms_update_member" ON public.shared_rooms;
CREATE POLICY "shared_rooms_update_member"
  ON public.shared_rooms FOR UPDATE TO authenticated
  USING (host_id = auth.uid() OR public.is_shared_room_member(id))
  WITH CHECK (host_id = auth.uid() OR public.is_shared_room_member(id));

DROP POLICY IF EXISTS "shared_rooms_delete_host" ON public.shared_rooms;
CREATE POLICY "shared_rooms_delete_host"
  ON public.shared_rooms FOR DELETE TO authenticated
  USING (host_id = auth.uid());

ALTER TABLE public.shared_room_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_room_members FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.shared_room_members FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.shared_room_members TO authenticated;

DROP POLICY IF EXISTS "shared_room_members_select_member" ON public.shared_room_members;
CREATE POLICY "shared_room_members_select_member"
  ON public.shared_room_members FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_shared_room_member(room_id) OR public.is_shared_room_host(room_id));

DROP POLICY IF EXISTS "shared_room_members_insert_host" ON public.shared_room_members;
CREATE POLICY "shared_room_members_insert_host"
  ON public.shared_room_members FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.is_shared_room_host(room_id));

DROP POLICY IF EXISTS "shared_room_members_update_self_or_host" ON public.shared_room_members;
CREATE POLICY "shared_room_members_update_self_or_host"
  ON public.shared_room_members FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_shared_room_host(room_id))
  WITH CHECK (user_id = auth.uid() OR public.is_shared_room_host(room_id));

DROP POLICY IF EXISTS "shared_room_members_delete_self_or_host" ON public.shared_room_members;
CREATE POLICY "shared_room_members_delete_self_or_host"
  ON public.shared_room_members FOR DELETE TO authenticated
  USING (user_id = auth.uid() OR public.is_shared_room_host(room_id));

ALTER TABLE public.shared_room_diaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_room_diaries FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.shared_room_diaries FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.shared_room_diaries TO authenticated;

DROP POLICY IF EXISTS "shared_room_diaries_select_member" ON public.shared_room_diaries;
CREATE POLICY "shared_room_diaries_select_member"
  ON public.shared_room_diaries FOR SELECT TO authenticated
  USING (public.is_shared_room_member(room_id) OR public.is_shared_room_host(room_id));

DROP POLICY IF EXISTS "shared_room_diaries_insert_member" ON public.shared_room_diaries;
CREATE POLICY "shared_room_diaries_insert_member"
  ON public.shared_room_diaries FOR INSERT TO authenticated
  WITH CHECK (author_id = auth.uid() AND (public.is_shared_room_member(room_id) OR public.is_shared_room_host(room_id)));

DROP POLICY IF EXISTS "shared_room_diaries_update_author" ON public.shared_room_diaries;
CREATE POLICY "shared_room_diaries_update_author"
  ON public.shared_room_diaries FOR UPDATE TO authenticated
  USING (author_id = auth.uid() AND (public.is_shared_room_member(room_id) OR public.is_shared_room_host(room_id)))
  WITH CHECK (author_id = auth.uid() AND (public.is_shared_room_member(room_id) OR public.is_shared_room_host(room_id)));

DROP POLICY IF EXISTS "shared_room_diaries_delete_author" ON public.shared_room_diaries;
CREATE POLICY "shared_room_diaries_delete_author"
  ON public.shared_room_diaries FOR DELETE TO authenticated
  USING (author_id = auth.uid() AND (public.is_shared_room_member(room_id) OR public.is_shared_room_host(room_id)));

ALTER TABLE public.shared_room_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_room_comments FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.shared_room_comments FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.shared_room_comments TO authenticated;

DROP POLICY IF EXISTS "shared_room_comments_select_member" ON public.shared_room_comments;
CREATE POLICY "shared_room_comments_select_member"
  ON public.shared_room_comments FOR SELECT TO authenticated
  USING (public.is_shared_room_member(room_id) OR public.is_shared_room_host(room_id));

DROP POLICY IF EXISTS "shared_room_comments_insert_member" ON public.shared_room_comments;
CREATE POLICY "shared_room_comments_insert_member"
  ON public.shared_room_comments FOR INSERT TO authenticated
  WITH CHECK (author_id = auth.uid() AND (public.is_shared_room_member(room_id) OR public.is_shared_room_host(room_id)));

DROP POLICY IF EXISTS "shared_room_comments_update_author" ON public.shared_room_comments;
CREATE POLICY "shared_room_comments_update_author"
  ON public.shared_room_comments FOR UPDATE TO authenticated
  USING (author_id = auth.uid() AND (public.is_shared_room_member(room_id) OR public.is_shared_room_host(room_id)))
  WITH CHECK (author_id = auth.uid() AND (public.is_shared_room_member(room_id) OR public.is_shared_room_host(room_id)));

DROP POLICY IF EXISTS "shared_room_comments_delete_author" ON public.shared_room_comments;
CREATE POLICY "shared_room_comments_delete_author"
  ON public.shared_room_comments FOR DELETE TO authenticated
  USING (author_id = auth.uid() AND (public.is_shared_room_member(room_id) OR public.is_shared_room_host(room_id)));

ALTER TABLE public.shared_room_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_room_messages FORCE ROW LEVEL SECURITY;
ALTER TABLE public.shared_room_messages REPLICA IDENTITY FULL;
REVOKE ALL ON TABLE public.shared_room_messages FROM PUBLIC, anon;
GRANT SELECT, INSERT, DELETE ON TABLE public.shared_room_messages TO authenticated;

DROP POLICY IF EXISTS "shared_room_messages_select_member" ON public.shared_room_messages;
CREATE POLICY "shared_room_messages_select_member"
  ON public.shared_room_messages FOR SELECT TO authenticated
  USING (public.is_shared_room_member(room_id) OR public.is_shared_room_host(room_id));

DROP POLICY IF EXISTS "shared_room_messages_insert_member" ON public.shared_room_messages;
CREATE POLICY "shared_room_messages_insert_member"
  ON public.shared_room_messages FOR INSERT TO authenticated
  WITH CHECK (author_id = auth.uid() AND (public.is_shared_room_member(room_id) OR public.is_shared_room_host(room_id)));

DROP POLICY IF EXISTS "shared_room_messages_delete_author" ON public.shared_room_messages;
CREATE POLICY "shared_room_messages_delete_author"
  ON public.shared_room_messages FOR DELETE TO authenticated
  USING (author_id = auth.uid() AND (public.is_shared_room_member(room_id) OR public.is_shared_room_host(room_id)));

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
    RAISE EXCEPTION 'Authentication required to join a shared room.' USING ERRCODE = '42501';
  END IF;

  v_code := upper(btrim(coalesce(invite_code, '')));
  IF v_code !~ '^[A-Z0-9]{6}$' THEN
    RAISE EXCEPTION 'Invalid invite code format.' USING ERRCODE = '22023';
  END IF;

  SELECT r.id INTO v_room_id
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
    room_id, user_id, display_name, color, x, z, can_decorate, can_purchase
  )
  VALUES (
    v_room_id, v_uid, v_nickname, '#c6d8fb', 0, 1.5, false, false
  )
  ON CONFLICT (room_id, user_id) DO NOTHING;

  RETURN v_room_id;
END;
$$;

ALTER FUNCTION public.join_shared_room_by_code(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.join_shared_room_by_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_shared_room_by_code(text) TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'shared_room_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.shared_room_messages;
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
