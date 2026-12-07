import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { diaryClient } from "@/lib/diary/client";
import { dateKey, useStore, type Diary } from "@/lib/store";
import { DiaryDetail } from "@/routes/diary.$id";

const WORKSPACE_ROOT = process.cwd();

function readProjectFile(relPath: string): string {
  return readFileSync(resolve(WORKSPACE_ROOT, relPath), "utf8");
}

function makeTodayDiary(overrides: Partial<Diary> = {}): Diary {
  return {
    id: "d-polish-1",
    date: dateKey(),
    createdAt: 1700000000000,
    updatedAt: null,
    score: 8,
    text: "오늘 저녁에 치킨을 먹어서 정말 행복했다.",
    emotion: "joy",
    keywords: ["치킨", "맛있", "다음에"],
    selectedKeywords: ["치킨"],
    summary: "치킨을 먹으며 즐거웠던 하루",
    analysisSource: "sample",
    ...overrides,
  };
}

function renderDiaryDetail(diaryId: string) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const calendarRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/calendar",
    component: () => <div>calendar</div>,
  });
  const diaryRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/diary/$id",
    component: DiaryDetail,
  });

  const router = createRouter({
    routeTree: rootRoute.addChildren([calendarRoute, diaryRoute]),
    history: createMemoryHistory({ initialEntries: [`/diary/${diaryId}`] }),
  });

  render(<RouterProvider router={router} />);
  return router;
}

describe("STEP 16-12-A: Google login label, analysis badge/notice, and diary detail/edit keyword separation", () => {
  beforeEach(() => {
    useStore.getState().resetDemo();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("removes duplicate leading 'G ' from Google login buttons while preserving OAuth handler", () => {
    const loginSrc = readProjectFile("src/routes/login.tsx");
    const signupSrc = readProjectFile("src/routes/signup.tsx");

    expect(loginSrc).not.toContain("G Google로 계속하기");
    expect(loginSrc).toContain(">Google로 계속하기</Btn>");
    expect(loginSrc).toContain("authClient.signInWithGoogle()");

    expect(signupSrc).not.toContain("G Google로 계속하기");
    expect(signupSrc).toContain(">Google로 계속하기</Btn>");
    expect(signupSrc).toContain("authClient.signInWithGoogle()");
  });

  it("removes the yellow fallback error notice from diary.new and unifies '기본 분석' / 'AI 분석' badges", () => {
    const newDiarySrc = readProjectFile("src/routes/diary.new.tsx");
    expect(newDiarySrc).not.toContain("AI 분석 서버와 연결되지 않아 대체(샘플) 분석 결과를 표시하고 있어요");
    expect(newDiarySrc).toContain(">AI 분석<");
    expect(newDiarySrc).toContain(">기본 분석<");
    expect(newDiarySrc).not.toContain("샘플 분석 (대체 분석)");
  });

  it("displays '기본 분석' for sample source and 'AI 분석' for ai/gemini source on DiaryDetail", async () => {
    const sampleDiary = makeTodayDiary({ id: "d-sample", analysisSource: "sample" });
    useStore.setState({ diaries: [sampleDiary], diaryOwnerId: "user-1" });

    renderDiaryDetail("d-sample");
    await waitFor(() => {
      expect(screen.getByText("기본 분석")).toBeTruthy();
    });
    expect(screen.queryByText("샘플 분석")).toBeNull();
    expect(screen.queryByText("AI 분석")).toBeNull();

    cleanup();

    const aiDiary = makeTodayDiary({ id: "d-ai", analysisSource: "ai" });
    useStore.setState({ diaries: [aiDiary], diaryOwnerId: "user-1" });

    renderDiaryDetail("d-ai");
    await waitFor(() => {
      expect(screen.getByText("AI 분석")).toBeTruthy();
    });
    expect(screen.queryByText("기본 분석")).toBeNull();
  });

  it("shows only the single saved representative keyword as read-only in view mode, and allows full selection/addition in edit mode", async () => {
    vi.spyOn(diaryClient, "connected", "get").mockReturnValue(false);
    const diary = makeTodayDiary({
      id: "d-kw-sep",
      keywords: ["치킨", "맛있", "다음에"],
      selectedKeywords: ["치킨"],
    });
    useStore.setState({ diaries: [diary], diaryOwnerId: "user-1" });

    renderDiaryDetail("d-kw-sep");

    // 1) View mode: only saved representative keyword #치킨 is shown (top chip + read-only pill)
    await waitFor(() => {
      expect(screen.getAllByText("#치킨")).toHaveLength(2);
    });
    expect(screen.queryByText("#맛있")).toBeNull();
    expect(screen.queryByText("#다음에")).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByLabelText("직접 키워드 입력")).toBeNull();
    expect(screen.queryByText("+ 추가")).toBeNull();

    // Action buttons remain intact
    expect(screen.getByText("📅 캘린더로 돌아가기")).toBeTruthy();
    expect(screen.getByText("📝 일기 수정")).toBeTruthy();
    expect(screen.getByText("🗑️ 일기 삭제")).toBeTruthy();

    // 2) Enter edit mode: all recommended keywords + custom keyword input appear
    fireEvent.click(screen.getByText("📝 일기 수정"));
    await waitFor(() => {
      expect(screen.getByRole("radio", { name: /#치킨/ })).toBeTruthy();
      expect(screen.getByRole("radio", { name: /#맛있/ })).toBeTruthy();
      expect(screen.getByRole("radio", { name: /#다음에/ })).toBeTruthy();
      expect(screen.getByLabelText("직접 키워드 입력")).toBeTruthy();
      expect(screen.getByText("+ 추가")).toBeTruthy();
    });

    // Add a custom keyword and save without changing body/score (no AI re-analysis needed)
    fireEvent.change(screen.getByLabelText("직접 키워드 입력"), { target: { value: "야식" } });
    fireEvent.click(screen.getByText("+ 추가"));
    fireEvent.click(screen.getByText("수정 완료"));

    // 3) Back in view mode: only the newly saved representative keyword #야식 is shown
    await waitFor(() => {
      expect(screen.getAllByText("#야식")).toHaveLength(2);
    });
    expect(screen.queryByText("#치킨")).toBeNull();
    expect(screen.queryByText("#맛있")).toBeNull();
    expect(screen.queryByText("#다음에")).toBeNull();
    expect(useStore.getState().diaries.find((d) => d.id === "d-kw-sep")?.selectedKeywords).toEqual(["야식"]);
  });
});
