// AI analysis module. Calls Supabase Edge Function `analyze-diary` (Gemini 2.5 Flash)
// and automatically falls back to `sampleAnalyzer` if offline, unconfigured, or if the API fails.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { supabase } from "@/lib/supabase";

export type EmotionId = "joy" | "calm" | "excited" | "sad" | "angry" | "tired";
export type AnalysisSource = "sample" | "ai" | "gemini";

export interface AnalysisResult {
  emotion: EmotionId;
  keywords: string[];
  /** 1-line summary from Gemini; the sample analyzer leaves it empty */
  summary: string;
  source: AnalysisSource;
}

export interface DiaryAnalyzer {
  name: string;
  isSample: boolean;
  analyze(text: string, score: number): Promise<AnalysisResult>;
}

const VALID_EMOTIONS = new Set<EmotionId>(["joy", "calm", "excited", "sad", "angry", "tired"]);

/* ---------------- sample (rule-based) analyzer ----------------
 * Ranks candidate keywords by how central they are to the diary:
 *  1. the object of an action ("와플을 먹었다" → 와플)        weight 5
 *  2. feeling / wish phrases ("맛있었다" → 맛있다, "또 먹고 싶다") weight 4
 *  3. specific topic words from the dictionary                    weight 3
 *  4. generic background words (학교, 회사, 오늘…)                weight 1, only used as filler
 */

const GENERIC = new Set(["학교", "회사", "집", "오늘", "어제", "내일", "아침", "점심", "저녁", "하루", "수업", "시간", "생각", "정말", "진짜", "너무", "그냥", "다음", "나", "우리", "같이"]);

// Phrase patterns → keyword (+ emotion hint)
const PHRASES: { re: RegExp; kw: string | ((m: RegExpMatchArray) => string); emotion?: EmotionId }[] = [
  { re: /(또|다시)\s*([가-힣]+?)고\s*싶/, kw: (m) => `다시 ${m[2]}고 싶다`, emotion: "joy" },
  { re: /맛있/, kw: "맛있다", emotion: "joy" },
  { re: /맛없/, kw: "맛없다", emotion: "sad" },
  { re: /재미있|재밌/, kw: "재미있다", emotion: "joy" },
  { re: /행복/, kw: "행복", emotion: "joy" },
  { re: /설레/, kw: "설렘", emotion: "excited" },
  { re: /기대/, kw: "기대", emotion: "excited" },
  { re: /신났|신나/, kw: "신남", emotion: "excited" },
  { re: /뿌듯/, kw: "뿌듯함", emotion: "joy" },
  { re: /편안|평온|여유/, kw: "여유", emotion: "calm" },
  { re: /피곤|지쳤|힘들/, kw: "피곤함", emotion: "tired" },
  { re: /졸리|졸려|졸았/, kw: "졸림", emotion: "tired" },
  { re: /슬프|슬펐/, kw: "슬픔", emotion: "sad" },
  { re: /우울/, kw: "우울", emotion: "sad" },
  { re: /외로/, kw: "외로움", emotion: "sad" },
  { re: /울었|눈물/, kw: "눈물", emotion: "sad" },
  { re: /화가|화났/, kw: "화남", emotion: "angry" },
  { re: /짜증/, kw: "짜증", emotion: "angry" },
  { re: /싸웠/, kw: "다툼", emotion: "angry" },
];

// Specific topic words (emotion hint optional)
const TOPICS: { word: string; kw?: string; emotion?: EmotionId }[] = [
  { word: "친구", emotion: "joy" }, { word: "카페", emotion: "calm" }, { word: "커피", emotion: "calm" },
  { word: "여행", emotion: "excited" }, { word: "야근", emotion: "tired" }, { word: "시험", emotion: "tired" },
  { word: "공부" }, { word: "가족", emotion: "calm" }, { word: "엄마", kw: "가족", emotion: "calm" }, { word: "아빠", kw: "가족", emotion: "calm" },
  { word: "산책", emotion: "calm" }, { word: "운동", emotion: "excited" }, { word: "영화", emotion: "joy" },
  { word: "음악", emotion: "calm" }, { word: "노래", emotion: "calm" }, { word: "비가", kw: "비", emotion: "calm" }, { word: "눈이", kw: "눈", emotion: "excited" },
  { word: "생일", emotion: "excited" }, { word: "선물", emotion: "joy" }, { word: "강아지", emotion: "joy" }, { word: "고양이", emotion: "joy" },
];

// Verbs that make the preceding noun the thing the diary is about
const ACTION = "(먹|마시|봤|보|샀|사|만들|했|하|들었|듣|읽|갔|가|받|그렸|탔)";
const OBJECT_RE = new RegExp(`([가-힣]{2,6})(을|를|에|에서|랑|이랑|와|과)\\s*(?:정말\\s*|너무\\s*|같이\\s*)?${ACTION}`, "g");

export const sampleAnalyzer: DiaryAnalyzer = {
  name: "샘플 분석기",
  isSample: true,
  async analyze(text, score) {
    await new Promise((r) => setTimeout(r, 600));
    const scores = new Map<string, number>();
    const add = (kw: string, w: number, pos: number) => {
      const v = w * 100 - pos * 0.01; // earlier mention breaks ties
      if ((scores.get(kw) ?? -Infinity) < v) scores.set(kw, v);
    };
    const tally: Partial<Record<EmotionId, number>> = {};
    const hint = (e?: EmotionId, w = 1) => e && (tally[e] = (tally[e] ?? 0) + w);

    for (const m of text.matchAll(OBJECT_RE)) {
      const noun = m[1]!;
      add(noun, GENERIC.has(noun) ? 1 : 5, m.index ?? 0);
    }
    for (const p of PHRASES) {
      const m = text.match(p.re);
      if (!m) continue;
      add(typeof p.kw === "string" ? p.kw : p.kw(m), 4, m.index ?? 0);
      hint(p.emotion, 2);
    }
    for (const t of TOPICS) {
      const i = text.indexOf(t.word);
      if (i < 0) continue;
      add(t.kw ?? t.word, 3, i);
      hint(t.emotion);
    }

    let keywords = [...scores.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
    // drop generic filler when there are enough meaningful keywords
    const meaningful = keywords.filter((k) => (scores.get(k) ?? 0) >= 200);
    if (meaningful.length >= 2) keywords = meaningful;
    keywords = keywords.filter((k, i) => !keywords.some((o, j) => j < i && o.includes(k))).slice(0, 3);

    let emotion: EmotionId = score >= 8 ? "joy" : score >= 6 ? "calm" : score >= 4 ? "tired" : "sad";
    const top = Object.entries(tally).sort((a, b) => b[1] - a[1])[0];
    if (top) emotion = top[0] as EmotionId;
    if (keywords.length === 0) keywords.push(score >= 6 ? "평범한 하루" : "생각 많은 날");
    return { emotion, keywords: keywords.slice(0, 3), summary: "", source: "sample" };
  },
};

interface EdgeAnalyzeResponse {
  emotion?: unknown;
  keywords?: unknown;
  summary?: unknown;
  error?: unknown;
}

export function createGeminiAnalyzer(
  client: SupabaseClient<Database> | null = supabase,
  fallback: DiaryAnalyzer = sampleAnalyzer,
): DiaryAnalyzer {
  return {
    name: "Gemini AI 분석기",
    isSample: false,
    async analyze(text, score) {
      const trimmed = text.trim();
      if (!trimmed) {
        return fallback.analyze(text, score);
      }
      if (!client) {
        console.warn(
          "[analyze-diary] Supabase client is not configured (check VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY). Falling back to sampleAnalyzer.",
        );
        return fallback.analyze(text, score);
      }

      try {
        const { data, error } = await client.functions.invoke<EdgeAnalyzeResponse>("analyze-diary", {
          body: { text: trimmed, score },
        });

        if (error || !data || data.error) {
          let detail: unknown = data?.error ?? error?.message ?? "Unknown Edge Function error";
          const ctx = (error as { context?: Response } | null)?.context;
          if (ctx && typeof ctx.clone === "function") {
            try {
              const errJson = (await ctx.clone().json()) as { error?: unknown };
              if (errJson?.error) detail = errJson.error;
            } catch {
              // ignore non-JSON error body
            }
          }
          console.warn("[analyze-diary] Edge Function returned an error; falling back to sampleAnalyzer:", detail);
          return fallback.analyze(text, score);
        }

        const emotion: EmotionId =
          typeof data.emotion === "string" && VALID_EMOTIONS.has(data.emotion as EmotionId)
            ? (data.emotion as EmotionId)
            : score >= 8
              ? "joy"
              : score >= 6
                ? "calm"
                : score >= 4
                  ? "tired"
                  : "sad";

        const keywords: string[] = [];
        if (Array.isArray(data.keywords)) {
          for (const kw of data.keywords) {
            if (typeof kw === "string") {
              const cleaned = kw.trim();
              if (cleaned && !keywords.includes(cleaned)) {
                keywords.push(cleaned);
              }
            }
            if (keywords.length >= 3) break;
          }
        }

        if (keywords.length === 0) {
          return fallback.analyze(text, score);
        }

        const summary = typeof data.summary === "string" ? data.summary.trim() : "";

        return {
          emotion,
          keywords,
          summary,
          source: "gemini",
        };
      } catch {
        return fallback.analyze(text, score);
      }
    },
  };
}

export const geminiAnalyzer: DiaryAnalyzer = createGeminiAnalyzer(supabase, sampleAnalyzer);

export const activeAnalyzer: DiaryAnalyzer = geminiAnalyzer;
