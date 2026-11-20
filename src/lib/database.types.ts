/**
 * Supabase Database Schema Type Definitions (Step 2: Member Profiles & Step 5: Emotion Diaries)
 *
 * Future schema notes:
 * - Confirmed personal room seasonal themes (5): "basic" | "spring" | "summer" | "autumn" | "winter"
 *   (stored as flexible `text` / `text[]` in DB to avoid breaking migrations when themes evolve).
 * - Personal diaries enforce UNIQUE(user_id, date) based on KST (YYYY-MM-DD).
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
