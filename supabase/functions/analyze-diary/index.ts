// Supabase Edge Function: analyze-diary
// Calls Google Gemini Flash REST API (gemini-3.8-flash with automatic model fallback)
// using GEMINI_API_KEY stored in Supabase Secrets to extract emotion, 1 to 3 core topic/event keywords,
// and a 1-line Korean summary.

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const VALID_EMOTIONS = new Set(["joy", "calm", "excited", "sad", "angry", "tired"]);

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const DEFAULT_GEMINI_MODELS = [
  "gemini-3.8-flash",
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
    "당신은 한국어 감정 일기 분석 도우미입니다.",
    "사용자가 작성한 일기 본문과 기분 점수(1~10점)를 읽고 반드시 아래 JSON 형식으로만 응답하세요.",
    "",
    "규칙:",
    '1. "emotion": 반드시 "joy", "calm", "excited", "sad", "angry", "tired" 중 가장 어울리는 1개만 선택하세요.',
    '2. "keywords": 일기 본문에 등장하는 핵심 소재·명사·사건·활동(예: 고양이, 산책, 시험, 카페, 친구, 와플 등)을 중요도 순으로 최소 1개 ~ 최대 3개까지 한국어 단어나 짧은 구절 배열로 추출하세요. 단순 감정 단어만 나열하지 말고 일기의 구체적인 소재를 우선 추출하세요.',
    '3. "summary": 일기 내용을 따뜻하고 자연스러운 한국어 한 줄(60자 이내)로 요약하세요.',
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
      temperature: 0.3,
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

    for (const modelName of candidateModels) {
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
        break;
      }

      lastErrorMessage =
        currentPayload?.error?.message ||
        `Gemini API (${modelName}) failed with status ${geminiRes.status}`;

      // If the model is unavailable/not found (404 or model deprecation), try the next candidate model
      const isModelUnavailable =
        geminiRes.status === 404 ||
        /no longer available|not found|not supported/i.test(lastErrorMessage);
      if (!isModelUnavailable) {
        return jsonResponse({ error: lastErrorMessage }, 502);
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

    const dedupedKeywords: string[] = [];
    if (Array.isArray(parsed.keywords)) {
      for (const item of parsed.keywords) {
        if (typeof item === "string") {
          const cleaned = item.trim();
          if (cleaned && !dedupedKeywords.includes(cleaned)) {
            dedupedKeywords.push(cleaned);
          }
        }
        if (dedupedKeywords.length >= 3) break;
      }
    }

    if (dedupedKeywords.length === 0) {
      dedupedKeywords.push(score >= 6 ? "평범한 하루" : "생각 많은 날");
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

