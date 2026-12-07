// AI analysis module. Calls Supabase Edge Function `analyze-diary` (Gemini Flash)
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

export interface AnalyzeOptions {
  /**
   * When true (e.g. diary edit re-analysis in a connected Supabase environment),
   * disables automatic sampleAnalyzer fallback and throws on any remote AI failure.
   */
  requireRemoteAi?: boolean | undefined;
  /**
   * Maximum time in milliseconds to wait for remote AI analysis before timing out.
   * Defaults to 8000ms to accommodate Edge Function cold starts while preventing infinite hangs.
   */
  timeoutMs?: number | undefined;
}

const DEFAULT_REMOTE_TIMEOUT_MS = 8000;

export interface DiaryAnalyzer {
  name: string;
  isSample: boolean;
  analyze(text: string, score: number, options?: AnalyzeOptions): Promise<AnalysisResult>;
}

const VALID_EMOTIONS = new Set<EmotionId>(["joy", "calm", "excited", "sad", "angry", "tired"]);

/**
 * Pure emotion/abstract words that must never be returned as calendar keywords
 * (emotions are already represented by the `emotion` field).
 */
const FORBIDDEN_EMOTION_KEYWORDS = new Set([
  "슬픔",
  "우울",
  "우울함",
  "기쁨",
  "즐거움",
  "화남",
  "분노",
  "짜증",
  "속상함",
  "속상",
  "피곤함",
  "피곤",
  "지침",
  "졸림",
  "행복",
  "행복함",
  "설렘",
  "기대",
  "신남",
  "뿌듯함",
  "여유",
  "외로움",
  "눈물",
  "다짐",
  "반성",
  "후회",
  "맛있다",
  "맛없다",
  "재미있다",
  "생각",
  "기분",
  "감정",
  "마음",
]);

/* ---------------- sample (context & topic rule-based) analyzer ----------------
 * Extracts 1~3 concrete subject/event/context keywords from the diary body
 * without returning abstract emotion words ("슬픔", "속상함", "다짐", etc.):
 *  1. Multi-word & contextual situation rules (e.g. "말을 잘 안 듣" -> "훈육", "강남역 카페", "전공 시험", "코딩 과제", "밤새" -> "밤샘")
 *  2. Object of an action ("크로플을 먹었다" → "크로플", "게임을 한다" → "게임")
 *  3. Concrete person / place / activity / food / daily topic dictionary
 *  4. Korean particle-stripped noun extraction for uncovered concrete nouns
 */

const STOPWORDS = new Set([
  "오늘",
  "어제",
  "내일",
  "아침",
  "점심",
  "저녁",
  "하루",
  "시간",
  "생각",
  "정말",
  "진짜",
  "너무",
  "그냥",
  "다음",
  "우리",
  "같이",
  "함께",
  "혼자",
  "조금",
  "많이",
  "계속",
  "다시",
  "갑자기",
  "오랜만",
  "요즘",
  "이번",
  "정신",
  "마음",
  "기분",
  "스트레스",
  "한숨",
  " 때문",
  "정도",
  "느낌",
  "생각보다",
]);

// Emotion-only hints (used purely to infer `emotion`, never added to `keywords`)
const EMOTION_HINTS: { re: RegExp; emotion: EmotionId; weight?: number }[] = [
  { re: /맛있|재미있|재밌|행복|뿌듯|스트레스\s*다\s*풀|좋았|최고/, emotion: "joy", weight: 2 },
  { re: /설레|기대|신났|신나|두근/, emotion: "excited", weight: 2 },
  { re: /편안|평온|여유|차분|힐링/, emotion: "calm", weight: 2 },
  { re: /피곤|지쳤|힘들|졸리|졸려|졸았|밤새|못\s*잤|정신\s*차리/, emotion: "tired", weight: 2 },
  { re: /슬프|슬펐|우울|외로|울었|눈물|속상/, emotion: "sad", weight: 2 },
  { re: /화가|화났|짜증|싸웠|열받|말을\s*잘\s*안\s*듣/, emotion: "angry", weight: 1 },
];

// High-priority compound phrases & contextual situation rules -> concrete keyword
const CONTEXT_RULES: { re: RegExp; kw: string | ((m: RegExpMatchArray) => string); weight: number; emotion?: EmotionId }[] = [
  { re: /([가-힣]{2,6}역)\s*(카페|맛집|식당|영화관|공원)/, kw: (m) => `${m[1]} ${m[2]}`, weight: 6, emotion: "joy" },
  { re: /전공\s*시험/, kw: "전공 시험", weight: 6, emotion: "tired" },
  { re: /(코딩|프로그래밍|개발|팀|조별)\s*(과제|프로젝트)/, kw: (m) => `${m[1]} ${m[2]}`, weight: 6, emotion: "tired" },
  { re: /말을\s*(?:잘\s*)?안\s*듣|혼냈|타일렀|훈육/, kw: "훈육", weight: 4 },
  { re: /밤새|밤샘|철야|한숨도\s*못\s*잤/, kw: "밤샘", weight: 5, emotion: "tired" },
  { re: /수다\s*떨|수다를/, kw: "수다", weight: 4, emotion: "joy" },
];

// Concrete topic words (people, activities, places, food, work/study, daily events)
const TOPICS: { word: string; kw?: string; emotion?: EmotionId; weight?: number }[] = [
  // Family & people
  { word: "아들", weight: 5 },
  { word: "딸", weight: 5 },
  { word: "아이들", kw: "아이", weight: 5 },
  { word: "아이", weight: 5 },
  { word: "육아", weight: 5 },
  { word: "엄마", weight: 4, emotion: "calm" },
  { word: "아빠", weight: 4, emotion: "calm" },
  { word: "부모님", weight: 4, emotion: "calm" },
  { word: "가족", weight: 4, emotion: "calm" },
  { word: "동생", weight: 4 },
  { word: "언니", weight: 4 },
  { word: "오빠", weight: 4 },
  { word: "형", weight: 4 },
  { word: "누나", weight: 4 },
  { word: "친구", weight: 4, emotion: "joy" },
  { word: "강아지", weight: 5, emotion: "joy" },
  { word: "고양이", weight: 5, emotion: "joy" },
  // Food & cafe
  { word: "크로플", weight: 5, emotion: "joy" },
  { word: "와플", weight: 5, emotion: "joy" },
  { word: "케이크", weight: 5, emotion: "joy" },
  { word: "디저트", weight: 4, emotion: "joy" },
  { word: "아메리카노", kw: "커피", weight: 4, emotion: "calm" },
  { word: "커피", weight: 4, emotion: "calm" },
  { word: "카페", weight: 4, emotion: "calm" },
  { word: "국수", weight: 5, emotion: "joy" },
  { word: "떡볶이", weight: 5, emotion: "joy" },
  { word: "파스타", weight: 5, emotion: "joy" },
  { word: "치킨", weight: 5, emotion: "joy" },
  { word: "피자", weight: 5, emotion: "joy" },
  { word: "삼겹살", weight: 5, emotion: "joy" },
  { word: "맛집", weight: 4, emotion: "joy" },
  { word: "요리", weight: 4, emotion: "calm" },
  // Hobby, leisure & daily life
  { word: "게임", weight: 5 },
  { word: "산책", weight: 4, emotion: "calm" },
  { word: "운동", weight: 4, emotion: "excited" },
  { word: "헬스", weight: 4, emotion: "excited" },
  { word: "러닝", weight: 4, emotion: "excited" },
  { word: "영화", weight: 4, emotion: "joy" },
  { word: "드라마", weight: 4, emotion: "joy" },
  { word: "독서", weight: 4, emotion: "calm" },
  { word: "음악", weight: 4, emotion: "calm" },
  { word: "노래", weight: 4, emotion: "calm" },
  { word: "여행", weight: 5, emotion: "excited" },
  { word: "쇼핑", weight: 4, emotion: "joy" },
  { word: "청소", weight: 4, emotion: "calm" },
  { word: "빨래", weight: 4, emotion: "calm" },
  { word: "생일", weight: 5, emotion: "excited" },
  { word: "선물", weight: 5, emotion: "joy" },
  // Study & work
  { word: "시험", weight: 4, emotion: "tired" },
  { word: "코딩", weight: 4 },
  { word: "과제", weight: 4, emotion: "tired" },
  { word: "공부", weight: 4 },
  { word: "수업", weight: 3 },
  { word: "강의", weight: 3 },
  { word: "발표", weight: 4, emotion: "tired" },
  { word: "면접", weight: 5, emotion: "tired" },
  { word: "야근", weight: 5, emotion: "tired" },
  { word: "회의", weight: 4, emotion: "tired" },
  { word: "출근", weight: 3, emotion: "tired" },
  { word: "퇴근", weight: 4, emotion: "joy" },
  { word: "알바", weight: 4, emotion: "tired" },
  { word: "병원", weight: 4, emotion: "tired" },
  // Weather
  { word: "비가", kw: "비", weight: 3, emotion: "calm" },
  { word: "비 오는", kw: "비", weight: 3, emotion: "calm" },
  { word: "눈이", kw: "눈", weight: 3, emotion: "excited" },
];

// Verbs that make the preceding noun the concrete object/topic of the diary
const ACTION =
  "(먹|마시|봤|보|샀|사|만들|했|하|한다|들었|듣|읽|갔|가|받|그렸|탔|풀|쳤|하느라)";
const OBJECT_RE = new RegExp(
  `([가-힣]{2,6})(?:을|를|에|에서|랑|이랑|와|과)\\s*(?:정말\\s*|너무\\s*|같이\\s*|또\\s*)?${ACTION}`,
  "g",
);

// Extract Korean noun stems attached to common particles (은/는/이/가/을/를/와/과/랑/이랑/에서/에/도)
const PARTICLE_NOUN_RE =
  /([가-힣]{2,5})(?:에서|이랑|으로|하고|에게|한테|부터|까지|은|는|이|가|을|를|와|과|랑|에|도)(?=\s|[.,!?]|$)/g;

// Contextual state/condition rules for short or emotional sentences (e.g. "힘들고 배고픈 하루였다")
// Used to synthesize 3~4 concrete situation/condition/need keywords when fewer than 3 primary nouns are found.
const STATE_SYNTHESIS_RULES: {
  re: RegExp;
  keywords: string[];
  emotion?: EmotionId;
}[] = [
  { re: /힘들|힘든|힘들었|고된|고되|지친|지쳤|기진맥진|녹초/, keywords: ["피곤한 하루", "고된 일상"], emotion: "tired" },
  { re: /배고프|배고픈|배고팠|허기|공복|굶|끼니/, keywords: ["배고픔", "휴식 필요"], emotion: "tired" },
  { re: /졸리|졸려|졸린|졸았|수면\s*부족|잠이\s*부족/, keywords: ["수면 부족", "휴식 필요"], emotion: "tired" },
  { re: /피곤|피로|무기력|방전/, keywords: ["피곤한 하루", "휴식 필요"], emotion: "tired" },
  { re: /바쁘|바쁜|바빴|정신없|쉴\s*틈/, keywords: ["바쁜 하루", "빡빡한 일정"], emotion: "tired" },
  { re: /아프|아팠|아픈|감기|몸살|두통|배탈/, keywords: ["컨디션 난조", "건강 챙기기"], emotion: "tired" },
  { re: /슬프|슬펐|슬픈|우울|눈물|울었|속상/, keywords: ["마음 돌보기", "조용한 위로"], emotion: "sad" },
  { re: /외로|외로운|쓸쓸|허전/, keywords: ["차분한 밤", "마음 돌보기"], emotion: "sad" },
  { re: /답답|막막|고민|걱정|불안/, keywords: ["깊은 고민", "마음 정리"], emotion: "sad" },
  { re: /화나|화났|짜증|열받|싸웠|억울/, keywords: ["스트레스 해소", "기분 전환"], emotion: "angry" },
  { re: /심심|무료|지루|한가/, keywords: ["한가로운 하루", "여유 시간"], emotion: "calm" },
  { re: /편안|평온|여유|차분|힐링|조용/, keywords: ["차분한 일상", "소소한 여유"], emotion: "calm" },
  { re: /설레|기대|신나|신났|두근/, keywords: ["설레는 하루", "기분 좋은 변화"], emotion: "excited" },
  { re: /행복|즐거|즐겁|좋았|기분\s*좋|뿌듯|최고/, keywords: ["기분 좋은 날", "소소한 행복"], emotion: "joy" },
];

const EMOTION_FALLBACK_POOLS: Record<EmotionId, string[]> = {
  tired: ["피곤한 하루", "고된 일상", "휴식 필요", "충전의 시간"],
  sad: ["마음 돌보기", "조용한 위로", "감정 정리", "차분한 하루"],
  angry: ["스트레스 해소", "기분 전환", "마음 진정", "휴식 필요"],
  joy: ["기분 좋은 날", "소소한 행복", "즐거운 일상", "에너지 충전"],
  excited: ["설레는 하루", "활기찬 일상", "기분 좋은 변화", "기대되는 내일"],
  calm: ["차분한 일상", "소소한 여유", "평온한 하루", "일상 기록"],
};

export const sampleAnalyzer: DiaryAnalyzer = {
  name: "샘플 분석기",
  isSample: true,
  async analyze(text, score) {
    const scores = new Map<string, number>();
    const add = (kw: string, w: number, pos: number) => {
      const cleaned = kw.trim();
      if (!cleaned || FORBIDDEN_EMOTION_KEYWORDS.has(cleaned) || STOPWORDS.has(cleaned)) return;
      const v = w * 100 - pos * 0.01; // earlier mention breaks ties
      if ((scores.get(cleaned) ?? -Infinity) < v) scores.set(cleaned, v);
    };
    const tally: Partial<Record<EmotionId, number>> = {};
    const hint = (e?: EmotionId, w = 1) => e && (tally[e] = (tally[e] ?? 0) + w);

    for (const eh of EMOTION_HINTS) {
      if (eh.re.test(text)) {
        hint(eh.emotion, eh.weight ?? 1);
      }
    }

    for (const rule of CONTEXT_RULES) {
      const m = text.match(rule.re);
      if (!m) continue;
      const kw = typeof rule.kw === "string" ? rule.kw : rule.kw(m);
      add(kw, rule.weight, m.index ?? 0);
      hint(rule.emotion, 2);
    }

    for (const m of text.matchAll(OBJECT_RE)) {
      const noun = m[1]!;
      if (!STOPWORDS.has(noun) && !FORBIDDEN_EMOTION_KEYWORDS.has(noun)) {
        add(noun, 5, m.index ?? 0);
      }
    }

    for (const t of TOPICS) {
      const i = text.indexOf(t.word);
      if (i < 0) continue;
      add(t.kw ?? t.word, t.weight ?? 4, i);
      hint(t.emotion);
    }

    for (const m of text.matchAll(PARTICLE_NOUN_RE)) {
      const stem = m[1]!;
      if (
        !STOPWORDS.has(stem) &&
        !FORBIDDEN_EMOTION_KEYWORDS.has(stem) &&
        !/(었|았|겠|한다|했다|하자|하느라|면서|는데|이라|여서|였다|이다)$/.test(stem)
      ) {
        add(stem, 2.5, m.index ?? 0);
      }
    }

    // Sort candidates by score descending, then drop shorter substrings that are already covered by a compound keyword
    const sorted = [...scores.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
    const deduped: string[] = [];
    for (const kw of sorted) {
      if (deduped.some((existing) => existing.includes(kw) || kw.includes(existing))) {
        // If a compound phrase (e.g. "강남역 카페", "전공 시험", "코딩 과제") is already selected, skip its sub-token
        continue;
      }
      deduped.push(kw);
      if (deduped.length >= 3) break;
    }

    // When primary concrete nouns are fewer than 3 (e.g. "힘들고 배고픈 하루였다"),
    // synthesize 3~4 context/condition/need recommendation keywords so the user never sees a lone "#일상 기록".
    const stateAdditions: string[] = [];
    for (const sRule of STATE_SYNTHESIS_RULES) {
      if (sRule.re.test(text)) {
        hint(sRule.emotion, 1);
        for (const candidate of sRule.keywords) {
          if (!stateAdditions.includes(candidate)) {
            stateAdditions.push(candidate);
          }
        }
      }
    }

    let emotion: EmotionId = score >= 8 ? "joy" : score >= 6 ? "calm" : score >= 4 ? "tired" : "sad";
    const top = Object.entries(tally).sort((a, b) => b[1] - a[1])[0];
    if (top) emotion = top[0] as EmotionId;

    if (deduped.length < 3) {
      // Interleave first keywords from each matched state rule before secondary ones
      // so "힘들고 배고픈 하루였다" prioritizes ["피곤한 하루", "배고픔", "고된 일상", "휴식 필요"]
      const primaryFromState: string[] = [];
      const secondaryFromState: string[] = [];
      for (const sRule of STATE_SYNTHESIS_RULES) {
        if (!sRule.re.test(text)) continue;
        if (sRule.keywords[0]) primaryFromState.push(sRule.keywords[0]);
        if (sRule.keywords[1]) secondaryFromState.push(sRule.keywords[1]);
      }
      const fallbackPool = [
        ...primaryFromState,
        ...secondaryFromState,
        ...(EMOTION_FALLBACK_POOLS[emotion] ?? EMOTION_FALLBACK_POOLS.calm),
      ];
      const targetCount = stateAdditions.length >= 2 && deduped.length === 0 ? 4 : 3;
      for (const candidate of fallbackPool) {
        if (deduped.length >= targetCount) break;
        if (!deduped.includes(candidate)) {
          deduped.push(candidate);
        }
      }
    }

    if (deduped.length === 0) deduped.push("일상 기록");
    return { emotion, keywords: deduped.slice(0, 4), summary: "", source: "sample" };
  },
};

interface EdgeAnalyzeResponse {
  emotion?: unknown;
  keywords?: unknown;
  summary?: unknown;
  error?: unknown;
  modelErrors?: unknown;
  model?: unknown;
}

export function createGeminiAnalyzer(
  client: SupabaseClient<Database> | null = supabase,
  fallback: DiaryAnalyzer = sampleAnalyzer,
): DiaryAnalyzer {
  return {
    name: "Gemini AI 분석기",
    isSample: false,
    async analyze(text, score, options) {
      const requireRemoteAi = Boolean(options?.requireRemoteAi);
      const timeoutMs =
        typeof options?.timeoutMs === "number" && options.timeoutMs > 0
          ? options.timeoutMs
          : DEFAULT_REMOTE_TIMEOUT_MS;
      const trimmed = text.trim();
      if (!trimmed) {
        if (requireRemoteAi) {
          throw new Error("Diary text is empty.");
        }
        return fallback.analyze(text, score);
      }
      if (!client) {
        if (requireRemoteAi) {
          throw new Error("Supabase client is not configured for remote AI analysis.");
        }
        console.warn(
          "[analyze-diary] Supabase client is not configured (check VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY). Falling back to sampleAnalyzer.",
        );
        return fallback.analyze(text, score);
      }

      let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
      try {
        // Sync active session access_token (auto-refreshing if near expiry) and attach user auth headers
        let accessToken: string | undefined;
        const authApi = (
          client as {
            auth?: {
              getSession?: () => Promise<{
                data?: { session?: { access_token?: string; expires_at?: number } | null };
              }>;
              refreshSession?: () => Promise<{
                data?: { session?: { access_token?: string } | null };
              }>;
            };
          }
        ).auth;
        const fnApi = client.functions as unknown as {
          invoke: SupabaseClient<Database>["functions"]["invoke"];
          setAuth?: (token: string) => void;
        };
        if (authApi && typeof authApi.getSession === "function") {
          try {
            const { data: sessionData } = await authApi.getSession();
            let session = sessionData?.session ?? null;
            const nowSec = Math.floor(Date.now() / 1000);
            if (
              session?.expires_at &&
              session.expires_at <= nowSec + 30 &&
              typeof authApi.refreshSession === "function"
            ) {
              const { data: refreshed } = await authApi.refreshSession();
              if (refreshed?.session?.access_token) {
                session = refreshed.session;
              }
            }
            if (session?.access_token) {
              accessToken = session.access_token;
              if (typeof fnApi.setAuth === "function") {
                fnApi.setAuth(accessToken);
              }
            }
          } catch {
            // Non-fatal: proceed to missing-session check below
          }

          if (!accessToken) {
            if (requireRemoteAi) {
              throw new Error("AI 일기 분석을 위해 로그인이 필요해요.");
            }
            return fallback.analyze(text, score);
          }
        }

        const invokeOptions: {
          body: { text: string; score: number };
          headers?: Record<string, string>;
        } = {
          body: { text: trimmed, score },
          ...(accessToken
            ? {
                headers: {
                  Authorization: `Bearer ${accessToken}`,
                  "x-user-token": accessToken,
                },
              }
            : {}),
        };

        const invokePromise = client.functions.invoke<EdgeAnalyzeResponse>(
          "analyze-diary",
          invokeOptions,
        );
        const timeoutPromise = new Promise<never>((_, reject) => {
          timeoutHandle = setTimeout(() => {
            reject(new Error(`AI analysis timed out after ${timeoutMs}ms`));
          }, timeoutMs);
        });

        const { data, error } = await Promise.race([invokePromise, timeoutPromise]);
        if (timeoutHandle) {
          clearTimeout(timeoutHandle);
          timeoutHandle = null;
        }

        if (error || !data || data.error) {
          let detail: unknown = data?.error ?? error?.message ?? "Unknown Edge Function error";
          let modelErrors: unknown = data?.modelErrors;
          const ctx = (error as { context?: Response } | null)?.context;
          const httpStatus = typeof ctx?.status === "number" ? ctx.status : undefined;

          if (ctx) {
            try {
              const rawText =
                typeof ctx.clone === "function"
                  ? await ctx.clone().text()
                  : typeof ctx.text === "function"
                    ? await ctx.text()
                    : "";
              if (rawText) {
                try {
                  const errJson = JSON.parse(rawText) as {
                    error?: unknown;
                    message?: unknown;
                    msg?: unknown;
                    modelErrors?: unknown;
                  };
                  if (errJson?.error) detail = errJson.error;
                  else if (errJson?.message) detail = errJson.message;
                  else if (errJson?.msg) detail = errJson.msg;
                  if (errJson?.modelErrors) modelErrors = errJson.modelErrors;
                } catch {
                  detail = rawText;
                }
              }
            } catch {
              // ignore body read error
            }
          }

          if (requireRemoteAi) {
            throw new Error(typeof detail === "string" ? detail : "Edge Function AI analysis failed");
          }

          const statusTag = httpStatus !== undefined ? ` (HTTP ${httpStatus})` : "";
          const hint =
            httpStatus === 401
              ? " -> Hint: Edge Function JWT verification rejected the request (common with sb_publishable_ keys or expired/guest tokens). Redeploy with: npx supabase functions deploy analyze-diary --no-verify-jwt"
              : httpStatus === 404
                ? " -> Hint: Edge Function 'analyze-diary' is not deployed. Run: npx supabase functions deploy analyze-diary --no-verify-jwt"
                : "";
          if (modelErrors !== undefined) {
            console.warn(
              `[analyze-diary] Edge Function returned an error${statusTag}; falling back to sampleAnalyzer:`,
              detail,
              modelErrors,
              hint,
            );
          } else if (hint) {
            console.warn(
              `[analyze-diary] Edge Function returned an error${statusTag}; falling back to sampleAnalyzer:`,
              detail,
              hint,
            );
          } else {
            console.warn(
              `[analyze-diary] Edge Function returned an error${statusTag}; falling back to sampleAnalyzer:`,
              detail,
            );
          }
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

        const rawKeywords: string[] = [];
        if (Array.isArray(data.keywords)) {
          for (const kw of data.keywords) {
            if (typeof kw === "string") {
              const cleaned = kw.replace(/^#+/, "").trim();
              if (cleaned && !rawKeywords.includes(cleaned)) {
                rawKeywords.push(cleaned);
              }
            }
          }
        }

        // Filter out pure emotion words if concrete keywords exist
        const concreteKeywords = rawKeywords.filter((kw) => !FORBIDDEN_EMOTION_KEYWORDS.has(kw));
        const keywords = (concreteKeywords.length > 0 ? concreteKeywords : rawKeywords).slice(0, 4);

        if (keywords.length === 0) {
          if (requireRemoteAi) {
            throw new Error("Remote AI returned no valid keywords.");
          }
          return fallback.analyze(text, score);
        }

        const summary = typeof data.summary === "string" ? data.summary.trim() : "";

        return {
          emotion,
          keywords,
          summary,
          source: "gemini",
        };
      } catch (err) {
        if (timeoutHandle) {
          clearTimeout(timeoutHandle);
          timeoutHandle = null;
        }
        if (requireRemoteAi) {
          throw err instanceof Error ? err : new Error("Remote AI analysis failed");
        }
        console.warn("[analyze-diary] Network or unexpected error; falling back to sampleAnalyzer:", err);
        return fallback.analyze(text, score);
      }
    },
  };
}

export const geminiAnalyzer: DiaryAnalyzer = createGeminiAnalyzer(supabase, sampleAnalyzer);

export const activeAnalyzer: DiaryAnalyzer = geminiAnalyzer;
