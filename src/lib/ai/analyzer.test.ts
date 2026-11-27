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
      keywords: ["고양이", "산책", "카페"], // capped at 3 (1~3 range)
      summary: "친구와 카페에서 와플을 먹고 고양이와 산책하며 행복했던 하루",
      source: "gemini",
    });

    // Also verify sampleAnalyzer caps candidate keywords at 3
    const sampleRes = await sampleAnalyzer.analyze(
      "친구랑 카페에서 커피를 마시고 강아지랑 고양이랑 산책하고 영화를 봤다.",
      9,
    );
    expect(sampleRes.keywords.length).toBeGreaterThanOrEqual(1);
    expect(sampleRes.keywords.length).toBeLessThanOrEqual(3);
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
});

