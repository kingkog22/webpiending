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
  "gemini-2.0-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
];
const PER_MODEL_TIMEOUT_MS = 4500;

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
    "한국어 감정 일기 분석가로서 일기 본문과 기분 점수(1~10)를 분석해 지정된 JSON으로만 응답하세요.",
    '1. "emotion": "joy" | "calm" | "excited" | "sad" | "angry" | "tired" 중 1개',
    '2. "keywords": 3~4개의 추천 키워드 배열 (각 12자 이내)',
    '   - "슬픔", "우울", "기쁨", "화남", "피곤", "행복", "생각", "기분", "하루" 같은 단일 추상 감정어는 금지합니다.',
    "   - 본문에 인물·장소·음식·할일 등 구체적 소재가 있으면 우선 추출하고(예: 강남역 카페, 크로플, 전공 시험, 코딩 과제, 밤샘),",
    '   - 본문이 짧은 상태·일상 문장(예: "힘들고 배고픈 하루였다")이면 상황·컨디션·필요를 나타내는 구체적 복합 명사구로 3~4개 구성하세요(예: "피곤한 하루", "배고픔", "고된 일상", "휴식 필요").',
    '3. "summary": 따뜻한 한국어 한 줄 요약(55자 이내)',
    "",
    '[예시 1] "우리 아들과 같이 있다. 말을 잘 안 듣는다. 또 게임을 한다. 정신 차리자." (4/10) -> {"emotion":"tired","keywords":["아들","게임","훈육"],"summary":"말을 잘 듣지 않고 게임하는 아들을 보며 마음을 다잡은 하루"}',
    '[예시 2] "비 오는 날 강남역 카페에서 친구랑 수다 떨면서 크로플 먹었다. 스트레스 다 풀림!" (9/10) -> {"emotion":"joy","keywords":["강남역 카페","친구","크로플"],"summary":"비 오는 날 강남역 카페에서 친구와 크로플을 먹으며 스트레스를 푼 하루"}',
    '[예시 3] "힘들고 배고픈 하루였다" (3/10) -> {"emotion":"tired","keywords":["피곤한 하루","배고픔","고된 일상","휴식 필요"],"summary":"힘들고 배고팠던 고된 하루를 보내며 따뜻한 식사와 휴식이 필요한 날"}',
  ].join("\n");

  const userPrompt = `기분 점수: ${score}/10\n일기 본문:\n${text}`;

  const configuredModel = Deno.env.get("GEMINI_MODEL")?.trim();
  const candidateModels = [
    ...(configuredModel ? [configuredModel] : []),
    ...DEFAULT_GEMINI_MODELS.filter((m) => m !== configuredModel),
  ];

  const buildRequestBody = (modelName: string, includeThinkingConfig = true) =>
    JSON.stringify({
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
        maxOutputTokens: 512,
        responseMimeType: "application/json",
        ...(includeThinkingConfig && modelName.includes("2.5")
          ? { thinkingConfig: { thinkingBudget: 0 } }
          : {}),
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
    let parsedResult: {
      emotion?: unknown;
      keywords?: unknown;
      summary?: unknown;
    } | null = null;
    let usedModel = "";
    let lastErrorMessage = "Gemini API request failed.";
    const modelErrors: Array<{ model: string; status?: number; message: string }> = [];

    for (const modelName of candidateModels) {
      const endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      try {
        let geminiRes = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: buildRequestBody(modelName, true),
          signal: AbortSignal.timeout(PER_MODEL_TIMEOUT_MS),
        });

        // If a 2.5 model rejects thinkingConfig with 400, retry once without thinkingConfig
        if (!geminiRes.ok && geminiRes.status === 400 && modelName.includes("2.5")) {
          geminiRes = await fetch(endpoint, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: buildRequestBody(modelName, false),
            signal: AbortSignal.timeout(PER_MODEL_TIMEOUT_MS),
          });
        }

        const currentPayload = (await geminiRes.json()) as GeminiResponse;

        if (geminiRes.ok) {
          const rawJsonText = currentPayload?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
          if (!rawJsonText) {
            lastErrorMessage = `Gemini API (${modelName}) returned an empty candidate text.`;
            modelErrors.push({ model: modelName, status: geminiRes.status, message: lastErrorMessage });
            continue;
          }
          try {
            parsedResult = JSON.parse(rawJsonText) as {
              emotion?: unknown;
              keywords?: unknown;
              summary?: unknown;
            };
            usedModel = modelName;
            break;
          } catch (parseErr) {
            const parseMsg = parseErr instanceof Error ? parseErr.message : "Invalid JSON output";
            lastErrorMessage = `Gemini API (${modelName}) JSON parse error: ${parseMsg}`;
            modelErrors.push({ model: modelName, status: geminiRes.status, message: lastErrorMessage });
            continue;
          }
        }

        lastErrorMessage =
          currentPayload?.error?.message ||
          `Gemini API (${modelName}) failed with status ${geminiRes.status}`;
        modelErrors.push({ model: modelName, status: geminiRes.status, message: lastErrorMessage });

        // If the API key itself is invalid, fail immediately without trying remaining models
        if (geminiRes.status === 400 && /API_KEY_INVALID|API key not valid/i.test(lastErrorMessage)) {
          break;
        }
      } catch (fetchErr) {
        lastErrorMessage =
          fetchErr instanceof Error ? fetchErr.message : `Timeout calling ${modelName}`;
        modelErrors.push({ model: modelName, message: lastErrorMessage });
      }
    }

    if (!parsedResult) {
      return jsonResponse({ error: lastErrorMessage, modelErrors }, 502);
    }

    const parsed = parsedResult;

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
    const dedupedKeywords = (concreteKeywords.length > 0 ? concreteKeywords : rawKeywords).slice(0, 4);

    if (dedupedKeywords.length === 0) {
      dedupedKeywords.push("일상 기록");
    }

    const summary =
      typeof parsed.summary === "string" ? parsed.summary.trim().slice(0, 120) : "";

    return jsonResponse({
      emotion,
      keywords: dedupedKeywords,
      summary,
      model: usedModel,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected error calling Gemini API.";
    return jsonResponse({ error: message }, 502);
  }
});
