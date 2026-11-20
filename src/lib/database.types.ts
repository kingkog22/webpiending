/**
 * Supabase Database Schema Type Definitions (Step 2: Member Profiles & RPC)
 *
 * Future schema notes:
 * - Confirmed personal room seasonal themes (5): "basic" | "spring" | "summer" | "autumn" | "winter"
 *   (stored as flexible `text` / `text[]` in DB to avoid breaking migrations when themes evolve).
 * - Personal diaries will enforce UNIQUE(user_id, date) based on KST (YYYY-MM-DD).
 * - Clovers, tickets, and reward ledgers will be mutated only via server-side transactional RPCs.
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

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: ProfileRow;
        Insert: ProfileInsert;
        Update: ProfileUpdate;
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
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};
