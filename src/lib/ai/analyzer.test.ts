import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { activeAnalyzer, createGeminiAnalyzer, geminiAnalyzer, sampleAnalyzer } from "./analyzer";

describe("Gemini AI Diary Analyzer (Supabase Edge Function analyze-diary + sampleAnalyzer fallback)", () => {
  it("exports geminiAnalyzer as activeAnalyzer", () => {
    expect(activeAnalyzer).toBe(geminiAnalyzer);
    expect(geminiAnalyzer.isSample).toBe(false);
  });

  it("invokes analyze-diary Edge Function and returns source: 'gemini' with extracted emotion, up to 3 keywords, and summary", async () => {
    const invokeMock = vi.fn().mockResolvedValue({
      data: {
        emotion: "joy",
        keywords: ["고양이", "산책", "카페", "와플", "친구"],
        summary: "친구와 카페에서 와플을 먹고 고양이와 산책하며 행복했던 하루",
      },
      error: null,
    });
    const mockClient = {
      functions: {
        invoke: invokeMock,
      },
    } as unknown as SupabaseClient<Database>;

    const analyzer = createGeminiAnalyzer(mockClient, sampleAnalyzer);
    const res = await analyzer.analyze("친구랑 카페에서 와플을 먹고 고양이랑 산책했다.", 9);

    expect(invokeMock).toHaveBeenCalledWith("analyze-diary", {
      body: {
        text: "친구랑 카페에서 와플을 먹고 고양이랑 산책했다.",
        score: 9,
      },
    });
    expect(res).toEqual({
      emotion: "joy",
      keywords: ["고양이", "산책", "카페", "와플"], // capped at 4 (3~4 recommendation keywords)
      summary: "친구와 카페에서 와플을 먹고 고양이와 산책하며 행복했던 하루",
      source: "gemini",
    });

    // Also verify sampleAnalyzer caps candidate keywords at 3~4 and extracts concrete context/topic keywords
    const sampleRes = await sampleAnalyzer.analyze(
      "친구랑 카페에서 커피를 마시고 강아지랑 고양이랑 산책하고 영화를 봤다.",
      9,
    );
    expect(sampleRes.keywords.length).toBeGreaterThanOrEqual(1);
    expect(sampleRes.keywords.length).toBeLessThanOrEqual(4);

    // Everyday emotional/state sentences like "힘들고 배고픈 하루였다" extract 3~4 context/state keywords instead of a lone "#일상 기록"
    const stateRes = await sampleAnalyzer.analyze("힘들고 배고픈 하루였다", 3);
    expect(stateRes.emotion).toBe("tired");
    expect(stateRes.keywords).toEqual(["피곤한 하루", "배고픔", "고된 일상", "휴식 필요"]);

    const ex1 = await sampleAnalyzer.analyze(
      "우리 아들과 같이 있다. 말을 잘 안 듣는다. 또 게임을 한다. 정신 차리자.",
      4,
    );
    expect(ex1.keywords).toEqual(expect.arrayContaining(["아들", "게임", "훈육"]));

    const ex2 = await sampleAnalyzer.analyze(
      "비 오는 날 강남역 카페에서 친구랑 수다 떨면서 크로플 먹었다. 스트레스 다 풀림!",
      9,
    );
    expect(ex2.keywords).toEqual(["강남역 카페", "크로플", "친구"]);

    const ex3 = await sampleAnalyzer.analyze(
      "내일 전공 시험인데 밤새 코딩 과제하느라 한숨도 못 잤다.",
      3,
    );
    expect(ex3.keywords).toEqual(["전공 시험", "코딩 과제", "밤샘"]);
  });

  it("automatically falls back to sampleAnalyzer when Edge Function returns an error, rate limit, or network failure", async () => {
    const fastFallback = {
      name: "Fast Fallback",
      isSample: true,
      analyze: vi.fn().mockResolvedValue({
        emotion: "calm",
        keywords: ["산책", "여유"],
        summary: "",
        source: "sample",
      }),
    };

    // Case 1: Edge Function error response
    const errorClient = {
      functions: {
        invoke: vi.fn().mockResolvedValue({
          data: null,
          error: { message: "Quota exceeded" },
        }),
      },
    } as unknown as SupabaseClient<Database>;
    const analyzer1 = createGeminiAnalyzer(errorClient, fastFallback);
    const res1 = await analyzer1.analyze("산책하며 여유로운 하루를 보냈다.", 7);
    expect(res1.source).toBe("sample");
    expect(res1.keywords).toEqual(["산책", "여유"]);

    // Case 2: Thrown network exception
    const throwingClient = {
      functions: {
        invoke: vi.fn().mockRejectedValue(new Error("Failed to fetch")),
      },
    } as unknown as SupabaseClient<Database>;
    const analyzer2 = createGeminiAnalyzer(throwingClient, fastFallback);
    const res2 = await analyzer2.analyze("산책하며 여유로운 하루를 보냈다.", 7);
    expect(res2.source).toBe("sample");

    // Case 3: Null Supabase client (unconfigured env)
    const analyzer3 = createGeminiAnalyzer(null, fastFallback);
    const res3 = await analyzer3.analyze("산책하며 여유로운 하루를 보냈다.", 7);
    expect(res3.source).toBe("sample");
  });

  it("throws without falling back to sampleAnalyzer when requireRemoteAi is true (strengthened Option B)", async () => {
    const fallbackSpy = {
      name: "Fallback Spy",
      isSample: true,
      analyze: vi.fn().mockResolvedValue({
        emotion: "calm" as const,
        keywords: ["산책"],
        summary: "",
        source: "sample" as const,
      }),
    };

    // 1. Edge Function error -> throws, fallback NEVER called
    const errClient = {
      functions: {
        invoke: vi.fn().mockResolvedValue({ data: null, error: { message: "500 server error" } }),
      },
    } as unknown as SupabaseClient<Database>;
    const a1 = createGeminiAnalyzer(errClient, fallbackSpy);
    await expect(a1.analyze("수정된 본문", 8, { requireRemoteAi: true })).rejects.toThrow();
    expect(fallbackSpy.analyze).not.toHaveBeenCalled();

    // 2. Network throw -> throws, fallback NEVER called
    const netClient = {
      functions: {
        invoke: vi.fn().mockRejectedValue(new Error("Failed to fetch")),
      },
    } as unknown as SupabaseClient<Database>;
    const a2 = createGeminiAnalyzer(netClient, fallbackSpy);
    await expect(a2.analyze("수정된 본문", 8, { requireRemoteAi: true })).rejects.toThrow();
    expect(fallbackSpy.analyze).not.toHaveBeenCalled();

    // 3. Invalid empty keywords response -> throws, fallback NEVER called
    const emptyKwClient = {
      functions: {
        invoke: vi.fn().mockResolvedValue({ data: { emotion: "joy", keywords: [], summary: "요약" }, error: null }),
      },
    } as unknown as SupabaseClient<Database>;
    const a3 = createGeminiAnalyzer(emptyKwClient, fallbackSpy);
    await expect(a3.analyze("수정된 본문", 8, { requireRemoteAi: true })).rejects.toThrow();
    expect(fallbackSpy.analyze).not.toHaveBeenCalled();

    // 4. Null client -> throws when requireRemoteAi is true
    const a4 = createGeminiAnalyzer(null, fallbackSpy);
    await expect(a4.analyze("수정된 본문", 8, { requireRemoteAi: true })).rejects.toThrow();
    expect(fallbackSpy.analyze).not.toHaveBeenCalled();
  });

  it("attaches authenticated user session bearer headers for sb_publishable_ compatibility and blocks unauthenticated remote calls", async () => {
    const setAuthMock = vi.fn();
    const invokeMock = vi.fn().mockResolvedValue({
      data: {
        emotion: "joy",
        keywords: ["강남역 카페", "크로플", "친구"],
        summary: "친구와 강남역 카페에서 크로플을 먹으며 즐거웠던 하루",
      },
      error: null,
    });
    const authedClient = {
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: {
            session: {
              access_token: "eyJhbGciOiJFUzI1NiJ9.user-jwt",
              expires_at: Math.floor(Date.now() / 1000) + 3600,
            },
          },
        }),
      },
      functions: {
        setAuth: setAuthMock,
        invoke: invokeMock,
      },
    } as unknown as SupabaseClient<Database>;

    const authedAnalyzer = createGeminiAnalyzer(authedClient, sampleAnalyzer);
    const authedRes = await authedAnalyzer.analyze("강남역 카페에서 친구랑 크로플을 먹었다.", 9);
    expect(setAuthMock).toHaveBeenCalledWith("eyJhbGciOiJFUzI1NiJ9.user-jwt");
    expect(invokeMock).toHaveBeenCalledWith("analyze-diary", {
      body: { text: "강남역 카페에서 친구랑 크로플을 먹었다.", score: 9 },
      headers: {
        Authorization: "Bearer eyJhbGciOiJFUzI1NiJ9.user-jwt",
        "x-user-token": "eyJhbGciOiJFUzI1NiJ9.user-jwt",
      },
    });
    expect(authedRes.source).toBe("gemini");

    // Logged-out client skips unauthenticated Edge invocation cleanly (or throws if requireRemoteAi is true)
    const unauthedInvoke = vi.fn();
    const unauthedClient = {
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      },
      functions: {
        invoke: unauthedInvoke,
      },
    } as unknown as SupabaseClient<Database>;
    const unauthedAnalyzer = createGeminiAnalyzer(unauthedClient, sampleAnalyzer);
    const guestRes = await unauthedAnalyzer.analyze("산책하며 여유로운 시간을 보냈다.", 7);
    expect(unauthedInvoke).not.toHaveBeenCalled();
    expect(guestRes.source).toBe("sample");

    await expect(
      unauthedAnalyzer.analyze("산책하며 여유로운 시간을 보냈다.", 7, { requireRemoteAi: true }),
    ).rejects.toThrow(/로그인/);
    expect(unauthedInvoke).not.toHaveBeenCalled();
  });
});
