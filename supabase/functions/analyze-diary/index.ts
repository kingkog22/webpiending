// Supabase Edge Function: analyze-diary
// Calls Google Gemini Flash REST API (gemini-3.8-flash with automatic model & high-demand fallback)
// using GEMINI_API_KEY stored in Supabase Secrets to extract emotion, 1 to 3 core context/topic/event keywords,
// and a 1-line Korean summary.

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const VALID_EMOTIONS = new Set(["joy", "calm", "excited", "sad", "angry", "tired"]);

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
  "행복",
  "행복함",
  "설렘",
  "기대",
  "신남",
  "외로움",
  "눈물",
  "다짐",
  "반성",
  "후회",
  "생각",
  "기분",
  "감정",
  "마음",
  "하루",
  "오늘",
  "일상",
]);

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const DEFAULT_GEMINI_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.8-flash-lite",
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.0-flash",
];

interface AnalyzeRequest {
  text?: unknown;
  score?: unknown;
}

interface GeminiCandidatePart {
  text?: string;
}

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: GeminiCandidatePart[];
    };
  }>;
  error?: {
    message?: string;
  };
}

interface GeminiModelListResponse {
  models?: Array<{
    name?: string;
    supportedGenerationMethods?: string[];
  }>;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function fallbackEmotionForScore(score: number): string {
  if (score >= 8) return "joy";
  if (score >= 6) return "calm";
  if (score >= 4) return "tired";
  return "sad";
}

function cleanKeyword(raw: string): string {
  return raw.replace(/^#+/, "").trim();
}

async function discoverFallbackModels(apiKey: string, tried: Set<string>): Promise<string[]> {
  try {
    const res = await fetch(`${GEMINI_API_BASE}?key=${encodeURIComponent(apiKey)}`);
    if (!res.ok) return [];
    const data = (await res.json()) as GeminiModelListResponse;
    if (!Array.isArray(data.models)) return [];
    const discovered: string[] = [];
    for (const m of data.models) {
      const fullName = typeof m.name === "string" ? m.name : "";
      const shortName = fullName.replace(/^models\//, "");
      if (
        shortName.startsWith("gemini-") &&
        !shortName.includes("embedding") &&
        !shortName.includes("imagen") &&
        !shortName.includes("veo") &&
        !shortName.includes("tts") &&
        !shortName.includes("audio") &&
        Array.isArray(m.supportedGenerationMethods) &&
        m.supportedGenerationMethods.includes("generateContent") &&
        !tried.has(shortName)
      ) {
        discovered.push(shortName);
      }
    }
    // Prefer flash models first
    discovered.sort((a, b) => {
      const aFlash = a.includes("flash") ? 0 : 1;
      const bFlash = b.includes("flash") ? 0 : 1;
      return aFlash - bFlash;
    });
    return discovered.slice(0, 3);
  } catch {
    return [];
  }
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed. Use POST." }, 405);
  }

  const apiKey = Deno.env.get("GEMINI_API_KEY")?.trim();
  if (!apiKey) {
    return jsonResponse(
      { error: "GEMINI_API_KEY is not configured in Supabase Secrets." },
      500,
    );
  }

  let body: AnalyzeRequest;
  try {
    body = (await req.json()) as AnalyzeRequest;
  } catch {
    return jsonResponse({ error: "Invalid JSON request body." }, 400);
  }

  const text = typeof body.text === "string" ? body.text.trim() : "";
  const rawScore = Number(body.score);
  const score = Number.isFinite(rawScore)
    ? Math.min(10, Math.max(1, Math.round(rawScore)))
    : 5;

  if (!text) {
    return jsonResponse({ error: "Diary text is required." }, 400);
  }

  const systemPrompt = [
    "당신은 일기의 전체 맥락과 핵심 사건을 정확히 짚어내는 한국어 감정 일기 분석 전문가입니다.",
    "사용자가 작성한 일기 본문과 기분 점수(1~10점)를 읽고 반드시 지정된 JSON 형식으로만 응답하세요.",
    "",
    "[핵심 규칙]",
    '1. "emotion": 일기의 전반적인 감정을 "joy", "calm", "excited", "sad", "angry", "tired" 중 가장 어울리는 1개로 분류하세요.',
    '2. "keywords" (최소 1개 ~ 최대 3개):',
    '   - [감정·추상어 추출 절대 금지]: "슬픔", "우울", "기쁨", "화남", "속상함", "피곤함", "행복", "짜증", "설렘", "다짐", "생각", "마음", "기분" 같은 단순 감정 형용사/명사나 추상적 태도어는 "emotion" 필드가 이미 담당하므로 "keywords" 배열에는 절대 넣지 마세요.',
    "   - [문맥·소재 중심 추출]: 일기 전체 맥락에서 '누가(인물/대상)', '무엇을 했고(구체적 행동/사건/음식/취미)', '어떤 상황·장소였는지(상황 요약 명사)'를 나타내는 구체적인 명사·사건·상황 키워드만 1~3개 추출하세요.",
    "   - 본문에 직접 등장하는 핵심 명사(예: 아들, 게임, 크로플, 강남역 카페, 전공 시험, 코딩 과제)와 본문 맥락을 한 단어로 요약한 구체적 상황 명사(예: 훈육, 밤샘, 수다, 야근, 산책)를 조합하세요.",
    '3. "summary": 일기 내용을 따뜻하고 자연스러운 한국어 한 줄(60자 이내)로 요약하세요.',
    "",
    "[Few-shot 입출력 예시]",
    '예시 1) 일기: "우리 아들과 같이 있다. 말을 잘 안 듣는다. 또 게임을 한다. 정신 차리자." (기분 4/10)',
    '-> {"emotion": "tired", "keywords": ["아들", "게임", "훈육"], "summary": "말을 잘 듣지 않고 게임하는 아들을 보며 마음을 다잡은 하루"}',
    "",
    '예시 2) 일기: "비 오는 날 강남역 카페에서 친구랑 수다 떨면서 크로플 먹었다. 스트레스 다 풀림!" (기분 9/10)',
    '-> {"emotion": "joy", "keywords": ["강남역 카페", "친구", "크로플"], "summary": "비 오는 날 강남역 카페에서 친구와 크로플을 먹으며 스트레스를 푼 하루"}',
    "",
    '예시 3) 일기: "내일 전공 시험인데 밤새 코딩 과제하느라 한숨도 못 잤다." (기분 3/10)',
    '-> {"emotion": "tired", "keywords": ["전공 시험", "코딩 과제", "밤샘"], "summary": "전공 시험을 앞두고 밤새 코딩 과제를 하느라 잠을 이루지 못한 하루"}',
  ].join("\n");

  const userPrompt = `기분 점수: ${score}/10\n일기 본문:\n${text}`;

  const configuredModel = Deno.env.get("GEMINI_MODEL")?.trim();
  const candidateModels = [
    ...(configuredModel ? [configuredModel] : []),
    ...DEFAULT_GEMINI_MODELS.filter((m) => m !== configuredModel),
  ];

  const requestBody = JSON.stringify({
    systemInstruction: {
      parts: [{ text: systemPrompt }],
    },
    contents: [
      {
        role: "user",
        parts: [{ text: userPrompt }],
      },
    ],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        properties: {
          emotion: {
            type: "STRING",
            enum: ["joy", "calm", "excited", "sad", "angry", "tired"],
          },
          keywords: {
            type: "ARRAY",
            items: { type: "STRING" },
          },
          summary: {
            type: "STRING",
          },
        },
        required: ["emotion", "keywords", "summary"],
      },
    },
  });

  try {
    let payload: GeminiResponse | null = null;
    let lastErrorMessage = "Gemini API request failed.";
    const triedModels = new Set<string>();

    const tryModelList = async (models: string[]) => {
      for (const modelName of models) {
        triedModels.add(modelName);
        const endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const geminiRes = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: requestBody,
        });

        const currentPayload = (await geminiRes.json()) as GeminiResponse;

        if (geminiRes.ok) {
          payload = currentPayload;
          return true;
        }

        lastErrorMessage =
          currentPayload?.error?.message ||
          `Gemini API (${modelName}) failed with status ${geminiRes.status}`;

        // Retry next model on 404, 429, 503 (high demand / overloaded), or model deprecation
        const shouldTryNextModel =
          geminiRes.status === 404 ||
          geminiRes.status === 429 ||
          geminiRes.status === 500 ||
          geminiRes.status === 502 ||
          geminiRes.status === 503 ||
          /no longer available|not found|not supported|high demand|overloaded|unavailable|quota/i.test(
            lastErrorMessage,
          );
        if (!shouldTryNextModel) {
          return false;
        }
      }
      return false;
    };

    await tryModelList(candidateModels);

    if (!payload) {
      const discovered = await discoverFallbackModels(apiKey, triedModels);
      if (discovered.length > 0) {
        await tryModelList(discovered);
      }
    }

    if (!payload) {
      return jsonResponse({ error: lastErrorMessage }, 502);
    }

    const rawJsonText = payload?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!rawJsonText) {
      return jsonResponse({ error: "Empty response from Gemini API." }, 502);
    }

    const parsed = JSON.parse(rawJsonText) as {
      emotion?: unknown;
      keywords?: unknown;
      summary?: unknown;
    };

    const emotion =
      typeof parsed.emotion === "string" && VALID_EMOTIONS.has(parsed.emotion)
        ? parsed.emotion
        : fallbackEmotionForScore(score);

    const rawKeywords: string[] = [];
    if (Array.isArray(parsed.keywords)) {
      for (const item of parsed.keywords) {
        if (typeof item === "string") {
          const cleaned = cleanKeyword(item);
          if (cleaned && !rawKeywords.includes(cleaned)) {
            rawKeywords.push(cleaned);
          }
        }
      }
    }

    // Filter out forbidden pure-emotion / abstract words first
    const concreteKeywords = rawKeywords.filter((kw) => !FORBIDDEN_EMOTION_KEYWORDS.has(kw));
    const dedupedKeywords = (concreteKeywords.length > 0 ? concreteKeywords : rawKeywords).slice(0, 3);

    if (dedupedKeywords.length === 0) {
      dedupedKeywords.push("일상 기록");
    }

    const summary =
      typeof parsed.summary === "string" ? parsed.summary.trim().slice(0, 120) : "";

    return jsonResponse({
      emotion,
      keywords: dedupedKeywords,
      summary,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected error calling Gemini API.";
    return jsonResponse({ error: message }, 502);
  }
});
