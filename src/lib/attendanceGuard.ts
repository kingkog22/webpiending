import type { AttendanceRecord } from "@/lib/attendance";

/** Paths where attendance rewards must neither be granted nor shown as a popup. */
export const ATTENDANCE_SUPPRESSED_PATHS = new Set<string>([
  "/",
  "/login",
  "/signup",
  "/nickname",
  "/reset-password",
  "/settings",
]);

export const NICKNAME_UPDATED_EVENT = "webpiending:nickname-updated";

export function normalizePathname(pathname: string): string {
  const trimmed = pathname.trim();
  if (!trimmed) return "/";
  return trimmed.length > 1 && trimmed.endsWith("/") ? trimmed.slice(0, -1) : trimmed;
}

/** Returns true for start, auth, and onboarding screens where attendance popup/grant is suppressed. */
export function isAttendanceSuppressedPath(pathname: string): boolean {
  const norm = normalizePathname(pathname);
  if (ATTENDANCE_SUPPRESSED_PATHS.has(norm)) return true;
  if (norm === "/auth" || norm.startsWith("/auth/")) return true;
  return false;
}

/** Returns true when the user is on an actual service screen (rooms, calendar, diary, settings, rewards, etc.). */
export function isServiceScreenPath(pathname: string): boolean {
  return !isAttendanceSuppressedPath(pathname);
}

export interface AttendanceGrantCheckInput {
  connected: boolean;
  pathname: string;
  today: string;
  attendance: Record<string, AttendanceRecord> | undefined;
  userId?: string | null | undefined;
  roomOwnerId?: string | null | undefined;
  roomLoaded?: boolean | undefined;
  nicknameReady?: boolean | undefined;
}

/**
 * Single shared decision path for whether today's attendance reward should be granted now.
 * - Never grants on start/auth/onboarding routes (offline or connected).
 * - Never grants if today's attendance record already exists.
 * - In connected mode, requires an authenticated user whose room data loaded for that exact user
 *   and whose nickname onboarding is verified complete.
 */
export function shouldGrantAttendanceToday(input: AttendanceGrantCheckInput): boolean {
  const {
    connected,
    pathname,
    today,
    attendance,
    userId = null,
    roomOwnerId = null,
    roomLoaded = false,
    nicknameReady = false,
  } = input;

  if (!isServiceScreenPath(pathname)) return false;
  if (attendance?.[today]) return false;

  if (!connected) {
    return true;
  }

  if (!userId) return false;
  if (!roomLoaded || roomOwnerId !== userId) return false;
  if (!nicknameReady) return false;

  return true;
}

export interface AttendancePopupVisibilityInput {
  connected: boolean;
  pathname: string;
  today: string;
  attendance: Record<string, AttendanceRecord> | undefined;
  userId?: string | null | undefined;
  roomOwnerId?: string | null | undefined;
  nicknameReady?: boolean | undefined;
}

/**
 * Determines whether today's attendance popup should be displayed on the current route.
 * Keeps granting and display strictly separated.
 */
export function shouldShowAttendancePopup(input: AttendancePopupVisibilityInput): boolean {
  const {
    connected,
    pathname,
    today,
    attendance,
    userId = null,
    roomOwnerId = null,
    nicknameReady = false,
  } = input;

  if (isAttendanceSuppressedPath(pathname)) return false;

  const rec = attendance?.[today];
  if (!rec || rec.popupSeen) return false;

  if (connected) {
    if (!userId) return false;
    if (roomOwnerId !== userId) return false;
    if (!nicknameReady) return false;
  }

  return true;
}

/** Notifies the root auth/attendance coordinator that the active user's nickname was saved. */
export function notifyNicknameUpdated(nickname?: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(NICKNAME_UPDATED_EVENT, { detail: { nickname } }));
}
