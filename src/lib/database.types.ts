/**
 * Supabase Database Schema Type Definitions
 * (Step 2: Member Profiles, Step 5: Emotion Diaries, Step 6: Personal Room/Rewards, Step 7: Shared Rooms)
 */

export type ConfirmedPersonalThemeId = "basic" | "spring" | "summer" | "autumn" | "winter";

export type ProfileRow = {
  id: string;
  nickname: string | null;
  created_at: string;
  updated_at: string;
};

export type ProfileInsert = {
  id: string;
  nickname?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type ProfileUpdate = {
  id?: string;
  nickname?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type DiaryRow = {
  id: string;
  user_id: string;
  date: string;
  score: number;
  text: string;
  emotion: string;
  keywords: string[];
  selected_keywords: string[];
  summary: string;
  analysis_source: string;
  created_at: string;
  updated_at: string;
};

export type DiaryInsert = {
  id?: string;
  user_id: string;
  date: string;
  score: number;
  text: string;
  emotion: string;
  keywords?: string[];
  selected_keywords?: string[];
  summary?: string;
  analysis_source?: string;
  created_at?: string;
  updated_at?: string;
};

export type DiaryUpdate = {
  id?: string;
  user_id?: string;
  date?: string;
  score?: number;
  text?: string;
  emotion?: string;
  keywords?: string[];
  selected_keywords?: string[];
  summary?: string;
  analysis_source?: string;
  created_at?: string;
  updated_at?: string;
};

export type ServerPersonalDiaryRewardPayload = {
  firstOfDay: boolean;
  earned: number;
  milestoneClovers: number;
  totalEarnedClovers: number;
  earnedTickets: number;
  newStreakMilestones: number[];
  newTicketMilestones: number[];
  streak: number;
  totalDiaryDays: number;
  clovers: number;
  tickets: number;
  diaryRewardDates: string[];
  claimedStreaks: number[];
  claimedTicketMilestones: number[];
};

export type CreatePersonalDiaryRpcResponse = {
  diary: DiaryRow;
  reward: ServerPersonalDiaryRewardPayload;
};

export type RedeemCouponRpcResponse = {
  code: string;
  addedClovers: number;
  addedTickets: number;
  clovers: number;
  tickets: number;
  redeemedCoupons: string[];
};

export type UserRoomRow = {
  user_id: string;
  theme: string;
  owned_themes: string[];
  basic_room_color: string;
  owned_furniture: string[];
  placements: unknown;
  snapshots: unknown;
  clovers: number;
  tickets: number;
  fashion_tickets: number;
  initial_grant_claimed: boolean;
  streak_count: number;
  last_diary_date: string | null;
  diary_reward_dates: string[];
  claimed_streaks: number[];
  claimed_ticket_milestones: number[];
  pending_streak_fashion: number[];
  streak_ticket_paid: number[];
  redeemed_coupons?: string[];
  attendance: unknown;
  limited_claims: unknown;
  character_look: unknown;
  owned_fashion: string[];
  gacha_history: unknown;
  created_at: string;
  updated_at: string;
};

export type UserRoomInsert = {
  user_id: string;
  theme?: string;
  owned_themes?: string[];
  basic_room_color?: string;
  owned_furniture?: string[];
  placements?: unknown;
  snapshots?: unknown;
  clovers?: number;
  tickets?: number;
  fashion_tickets?: number;
  initial_grant_claimed?: boolean;
  streak_count?: number;
  last_diary_date?: string | null;
  diary_reward_dates?: string[];
  claimed_streaks?: number[];
  claimed_ticket_milestones?: number[];
  pending_streak_fashion?: number[];
  streak_ticket_paid?: number[];
  redeemed_coupons?: string[];
  attendance?: unknown;
  limited_claims?: unknown;
  character_look?: unknown;
  owned_fashion?: string[];
  gacha_history?: unknown;
  created_at?: string;
  updated_at?: string;
};

export type UserRoomUpdate = {
  user_id?: string;
  theme?: string;
  owned_themes?: string[];
  basic_room_color?: string;
  owned_furniture?: string[];
  placements?: unknown;
  snapshots?: unknown;
  clovers?: number;
  tickets?: number;
  fashion_tickets?: number;
  initial_grant_claimed?: boolean;
  streak_count?: number;
  last_diary_date?: string | null;
  diary_reward_dates?: string[];
  claimed_streaks?: number[];
  claimed_ticket_milestones?: number[];
  pending_streak_fashion?: number[];
  streak_ticket_paid?: number[];
  redeemed_coupons?: string[];
  attendance?: unknown;
  limited_claims?: unknown;
  character_look?: unknown;
  owned_fashion?: string[];
  gacha_history?: unknown;
  created_at?: string;
  updated_at?: string;
};

export type SharedRoomRow = {
  id: string;
  name: string;
  code: string;
  host_id: string;
  level: number;
  color: string;
  theme: string;
  owned_themes: string[];
  owned_furniture: string[];
  placements: unknown;
  clovers: number;
  tickets: number;
  badges: unknown;
  member_days: unknown;
  layout_revision?: number;
  created_at: string;
  updated_at: string;
};

export type SharedRoomInsert = {
  id?: string;
  name: string;
  code: string;
  host_id: string;
  level?: number;
  color?: string;
  theme?: string;
  owned_themes?: string[];
  owned_furniture?: string[];
  placements?: unknown;
  clovers?: number;
  tickets?: number;
  badges?: unknown;
  member_days?: unknown;
  layout_revision?: number;
  created_at?: string;
  updated_at?: string;
};

export type SharedRoomUpdate = {
  id?: string;
  name?: string;
  code?: string;
  host_id?: string;
  level?: number;
  color?: string;
  theme?: string;
  owned_themes?: string[];
  owned_furniture?: string[];
  placements?: unknown;
  clovers?: number;
  tickets?: number;
  badges?: unknown;
  member_days?: unknown;
  layout_revision?: number;
  created_at?: string;
  updated_at?: string;
};

export type SharedRoomMemberRow = {
  room_id: string;
  user_id: string;
  display_name: string;
  color: string;
  x: number;
  z: number;
  can_decorate: boolean;
  can_purchase: boolean;
  joined_at: string;
  updated_at: string;
};

export type SharedRoomMemberInsert = {
  room_id: string;
  user_id: string;
  display_name?: string;
  color?: string;
  x?: number;
  z?: number;
  can_decorate?: boolean;
  can_purchase?: boolean;
  joined_at?: string;
  updated_at?: string;
};

export type SharedRoomMemberUpdate = {
  room_id?: string;
  user_id?: string;
  display_name?: string;
  color?: string;
  x?: number;
  z?: number;
  can_decorate?: boolean;
  can_purchase?: boolean;
  joined_at?: string;
  updated_at?: string;
};

export type SharedRoomDiaryRow = {
  id: string;
  room_id: string;
  author_id: string;
  author_name: string;
  date: string;
  text: string;
  first_of_day: boolean;
  created_at: string;
  updated_at: string | null;
};

export type SharedRoomDiaryInsert = {
  id?: string;
  room_id: string;
  author_id: string;
  author_name: string;
  date: string;
  text: string;
  first_of_day?: boolean;
  created_at?: string;
  updated_at?: string | null;
};

export type SharedRoomDiaryUpdate = {
  id?: string;
  room_id?: string;
  author_id?: string;
  author_name?: string;
  date?: string;
  text?: string;
  first_of_day?: boolean;
  created_at?: string;
  updated_at?: string | null;
};

export type SharedRoomCommentRow = {
  id: string;
  diary_id: string;
  room_id: string;
  author_id: string;
  author_name: string;
  text: string;
  created_at: string;
  updated_at: string | null;
};

export type SharedRoomCommentInsert = {
  id?: string;
  diary_id: string;
  room_id: string;
  author_id: string;
  author_name: string;
  text: string;
  created_at?: string;
  updated_at?: string | null;
};

export type SharedRoomCommentUpdate = {
  id?: string;
  diary_id?: string;
  room_id?: string;
  author_id?: string;
  author_name?: string;
  text?: string;
  created_at?: string;
  updated_at?: string | null;
};

export type SharedRoomMessageRow = {
  id: string;
  room_id: string;
  author_id: string;
  author_name: string;
  text: string;
  created_at: string;
};

export type SharedRoomMessageInsert = {
  id?: string;
  room_id: string;
  author_id: string;
  author_name: string;
  text: string;
  created_at?: string;
};

export type SharedRoomMessageUpdate = {
  id?: string;
  room_id?: string;
  author_id?: string;
  author_name?: string;
  text?: string;
  created_at?: string;
};

export type SharedRoomRewardClaimRow = {
  id: string;
  room_id: string;
  user_id: string;
  reward_type: "attendance" | "first_diary";
  reward_date: string;
  amount: number;
  created_at: string;
};

export type SharedRoomRewardClaimInsert = {
  id?: string;
  room_id: string;
  user_id?: string;
  reward_type: "attendance" | "first_diary";
  reward_date: string;
  amount: number;
  created_at?: string;
};

export type SharedRoomRewardClaimUpdate = {
  id?: string;
  room_id?: string;
  user_id?: string;
  reward_type?: "attendance" | "first_diary";
  reward_date?: string;
  amount?: number;
  created_at?: string;
};

export type SharedRoomLayoutLockRow = {
  room_id: string;
  editor_user_id: string | null;
  lock_token: string;
  lock_revision: number;
  expires_at: string;
  updated_at: string;
};

export type SharedRoomLayoutLockInsert = {
  room_id: string;
  editor_user_id?: string | null;
  lock_token?: string;
  lock_revision?: number;
  expires_at?: string;
  updated_at?: string;
};

export type SharedRoomLayoutLockUpdate = {
  room_id?: string;
  editor_user_id?: string | null;
  lock_token?: string;
  lock_revision?: number;
  expires_at?: string;
  updated_at?: string;
};

export type SharedRoomActivityLogRow = {
  id: string;
  room_id: string;
  actor_user_id: string | null;
  actor_name: string;
  event_type: string;
  payload: unknown;
  idempotency_key: string | null;
  created_at: string;
};

export type SharedRoomActivityLogInsert = {
  id?: string;
  room_id: string;
  actor_user_id?: string | null;
  actor_name?: string;
  event_type: string;
  payload?: unknown;
  idempotency_key?: string | null;
  created_at?: string;
};

export type SharedRoomActivityLogUpdate = {
  id?: string;
  room_id?: string;
  actor_user_id?: string | null;
  actor_name?: string;
  event_type?: string;
  payload?: unknown;
  idempotency_key?: string | null;
  created_at?: string;
};

export type PreviewSharedRoomRpcResponse = {
  roomId: string;
  name: string;
  code: string;
  memberCount: number;
  maxMembers: number;
  alreadyMember: boolean;
};

export type LeaveSharedRoomRpcResponse = {
  roomId: string;
  deletedRoom: boolean;
};

export type TransferSharedRoomHostRpcResponse = {
  roomId: string;
  previousHostId: string;
  newHostId: string;
  newHostName: string;
};

export type UpdateSharedRoomPermsRpcResponse = {
  roomId: string;
  targetUserId: string;
  canDecorate: boolean;
};

export type ExpandSharedRoomLevelRpcResponse = {
  roomId: string;
  level: number;
};

export type ManageSharedRoomRpcResponse = {
  roomId: string;
  action: "rename" | "delete";
  name?: string;
  deleted?: boolean;
};

export type ClaimSharedRoomAttendanceRpcResponse = {
  roomId: string;
  date: string;
  granted: boolean;
  amount: number;
  clovers: number;
};

export type CreateSharedRoomDiaryRpcResponse = {
  diary: SharedRoomDiaryRow;
  firstOfDay: boolean;
  earned: number;
  clovers: number;
};

export type DeleteSharedRoomDiaryRpcResponse = {
  diaryId: string;
  roomId: string;
  deleted: boolean;
};

export type PurchaseSharedRoomFurnitureRpcResponse = {
  roomId: string;
  furnitureId: string;
  furnitureName: string;
  spentClovers: number;
  clovers: number;
  ownedFurniture: string[];
};

export type AcquireSharedRoomEditLockRpcResponse = {
  acquired: boolean;
  roomId: string;
  editorUserId: string;
  editorName: string;
  lockToken?: string;
  expiresAt: string;
  layoutRevision: number;
};

export type HeartbeatSharedRoomEditLockRpcResponse = {
  ok: boolean;
  roomId: string;
  expiresAt?: string;
};

export type ReleaseSharedRoomEditLockRpcResponse = {
  released: boolean;
  roomId: string;
};

export type SaveSharedRoomLayoutRpcResponse = {
  roomId: string;
  layoutRevision: number;
  color: string;
  placements: unknown;
  changeType?: "none" | "color" | "placements" | "both";
};

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: ProfileRow;
        Insert: ProfileInsert;
        Update: ProfileUpdate;
        Relationships: [];
      };
      diaries: {
        Row: DiaryRow;
        Insert: DiaryInsert;
        Update: DiaryUpdate;
        Relationships: [];
      };
      user_rooms: {
        Row: UserRoomRow;
        Insert: UserRoomInsert;
        Update: UserRoomUpdate;
        Relationships: [];
      };
      shared_rooms: {
        Row: SharedRoomRow;
        Insert: SharedRoomInsert;
        Update: SharedRoomUpdate;
        Relationships: [];
      };
      shared_room_members: {
        Row: SharedRoomMemberRow;
        Insert: SharedRoomMemberInsert;
        Update: SharedRoomMemberUpdate;
        Relationships: [];
      };
      shared_room_diaries: {
        Row: SharedRoomDiaryRow;
        Insert: SharedRoomDiaryInsert;
        Update: SharedRoomDiaryUpdate;
        Relationships: [];
      };
      shared_room_comments: {
        Row: SharedRoomCommentRow;
        Insert: SharedRoomCommentInsert;
        Update: SharedRoomCommentUpdate;
        Relationships: [];
      };
      shared_room_messages: {
        Row: SharedRoomMessageRow;
        Insert: SharedRoomMessageInsert;
        Update: SharedRoomMessageUpdate;
        Relationships: [];
      };
      shared_room_reward_claims: {
        Row: SharedRoomRewardClaimRow;
        Insert: SharedRoomRewardClaimInsert;
        Update: SharedRoomRewardClaimUpdate;
        Relationships: [];
      };
      shared_room_layout_locks: {
        Row: SharedRoomLayoutLockRow;
        Insert: SharedRoomLayoutLockInsert;
        Update: SharedRoomLayoutLockUpdate;
        Relationships: [];
      };
      shared_room_activity_logs: {
        Row: SharedRoomActivityLogRow;
        Insert: SharedRoomActivityLogInsert;
        Update: SharedRoomActivityLogUpdate;
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      check_nickname_available: {
        Args: { target_nickname: string };
        Returns: boolean;
      };
      create_personal_diary: {
        Args: {
          p_date: string;
          p_score: number;
          p_text: string;
          p_emotion: string;
          p_keywords: string[];
          p_selected_keywords: string[];
          p_summary?: string;
          p_analysis_source?: string;
          p_id?: string | null;
        };
        Returns: CreatePersonalDiaryRpcResponse;
      };
      redeem_coupon: {
        Args: {
          p_code: string;
        };
        Returns: RedeemCouponRpcResponse;
      };
      is_shared_room_member: {
        Args: { target_room_id: string };
        Returns: boolean;
      };
      is_shared_room_host: {
        Args: { target_room_id: string };
        Returns: boolean;
      };
      preview_shared_room_by_code: {
        Args: { invite_code: string };
        Returns: PreviewSharedRoomRpcResponse | null;
      };
      join_shared_room_by_code: {
        Args: { invite_code: string };
        Returns: string | null;
      };
      leave_shared_room: {
        Args: { p_room_id: string };
        Returns: LeaveSharedRoomRpcResponse;
      };
      transfer_shared_room_host: {
        Args: { p_room_id: string; p_new_host_id: string };
        Returns: TransferSharedRoomHostRpcResponse;
      };
      update_shared_room_member_permissions: {
        Args: { p_room_id: string; p_target_user_id: string; p_can_decorate: boolean };
        Returns: UpdateSharedRoomPermsRpcResponse;
      };
      expand_shared_room_level: {
        Args: { p_room_id: string };
        Returns: ExpandSharedRoomLevelRpcResponse;
      };
      manage_shared_room: {
        Args: { p_room_id: string; p_action: string; p_name?: string | null };
        Returns: ManageSharedRoomRpcResponse;
      };
      claim_shared_room_attendance: {
        Args: { p_room_id: string };
        Returns: ClaimSharedRoomAttendanceRpcResponse;
      };
      create_shared_room_diary: {
        Args: { p_room_id: string; p_text: string; p_id?: string | null };
        Returns: CreateSharedRoomDiaryRpcResponse;
      };
      delete_shared_room_diary: {
        Args: { p_diary_id: string };
        Returns: DeleteSharedRoomDiaryRpcResponse;
      };
      purchase_shared_room_furniture: {
        Args: { p_room_id: string; p_furniture_id: string };
        Returns: PurchaseSharedRoomFurnitureRpcResponse;
      };
      acquire_shared_room_edit_lock: {
        Args: { p_room_id: string };
        Returns: AcquireSharedRoomEditLockRpcResponse;
      };
      heartbeat_shared_room_edit_lock: {
        Args: { p_room_id: string; p_lock_token: string };
        Returns: HeartbeatSharedRoomEditLockRpcResponse;
      };
      release_shared_room_edit_lock: {
        Args: { p_room_id: string; p_lock_token?: string | null };
        Returns: ReleaseSharedRoomEditLockRpcResponse;
      };
      save_shared_room_layout: {
        Args: {
          p_room_id: string;
          p_lock_token?: string | null;
          p_expected_revision?: number | null;
          p_placements: unknown;
          p_color?: string | null;
        };
        Returns: SaveSharedRoomLayoutRpcResponse;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};
