-- =============================================================================
-- Migration: 20261208_shared_room_initial_clovers.sql
-- Purpose:
--   Set default initial shared-room clovers to 100 for newly created rooms.
--   Non-destructive: does NOT modify clovers of any existing public.shared_rooms rows.
-- =============================================================================

BEGIN;

ALTER TABLE public.shared_rooms
  ALTER COLUMN clovers SET DEFAULT 100;

NOTIFY pgrst, 'reload schema';

COMMIT;
