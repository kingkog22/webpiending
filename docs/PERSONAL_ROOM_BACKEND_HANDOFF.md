# 웹피엔딩 개인룸 백엔드 연동 준비 및 개발 인계 문서

> **문서 버전**: Stage 9-1 (개인룸 1~9단계 구현 및 브라우저 검수 완료 기준)  
> **기준 브랜치**: `feature/personal-room`  
> **대상 독자**: 팀원 2 (Supabase 백엔드 개발 담당)  
> **문서 범위**: 개인룸 및 공통 계정·일기·출석·재화·상점·테마·스냅샷 연동 가이드  
> **제외 범위**: 공유룸(`sharedRooms`, `sharedDiaries`, `sharedRoomStates` 등)은 추후 별도 공통 PRD 작성 후 설계 예정

---

## 1. 현재 구현 현황 및 저장소 상태

### 1-1. 프론트엔드 완성 현황
- 개인룸 1~9단계(기본·봄·여름·가을·겨울 5종 테마 실내/외부 3D, 가구 19종, 배치·이동·회전·보관·되돌리기, 쿠션 부착, 상점·3D 미리보기, 무료 테마 미리보기, 테마권 구매·해금·적용) 구현 및 브라우저 검수 완료.
- 전체 자동 테스트 **115/115 통과**, `tsc --noEmit` 오류 0건, 프로덕션 빌드(클라이언트 + SSR) 통과.

### 1-2. 현재 저장소의 Supabase 구현 현황 (실제 vs 제안 구분)
- **실제 구현 상태 (`feature/personal-room` 기준)**:
  - `package.json` 및 `src/` 내에 `@supabase/supabase-js` 의존성, Supabase 클라이언트 초기화 코드, SQL 마이그레이션 파일이 **아직 존재하지 않음**.
  - 모든 사용자 데이터는 클라이언트 브라우저 `localStorage` (`webpiending-v1`, Zustand `persist` v15)에 저장됨.
  - 계정 경계(`src/lib/auth/client.ts`)는 `pendingAuth` 플레이스홀더(`connected: false`) 상태이며, 일기 분석(`src/lib/ai/analyzer.ts`)은 규칙 기반 `sampleAnalyzer`가 연결되어 있음.
  - **팀원 2의 별도 브랜치에 구현된 Supabase 설정/테이블/인증 상태는 현재 브랜치에서 확인 불가.**
- **본 문서의 DB 스키마·RLS·RPC 설계**:
  - 모두 현재 프론트엔드 실제 코드 분석을 바탕으로 한 **제안(Proposed) 설계**이며, 아직 실제 DB에 적용되지 않았음.

---

## 2. 분석 대상 기능별 코드 맵

| 기능 영역 | 주요 파일 | 핵심 함수 / 컴포넌트 |
| --- | --- | --- |
| 회원가입·로그인·비밀번호 재설정 | `src/lib/auth/client.ts`, `src/lib/auth/validation.ts`, `src/routes/login.tsx`, `src/routes/signup.tsx`, `src/routes/reset-password.tsx` | `authClient`, `validateEmail`, `validatePassword`, `validateNickname` |
| 사용자 프로필·닉네임 | `src/lib/auth/client.ts`, `src/routes/nickname.tsx`, `src/lib/store.ts` | `checkNickname`, `setNickname`, `currentNickname`, `characterLooks`, `setMyLook` |
| 개인 일기 작성·수정·열람 | `src/lib/store.ts`, `src/routes/diary.mood.tsx`, `src/routes/diary.new.tsx`, `src/routes/diary.$id.tsx`, `src/routes/calendar.tsx` | `addDiary`, `updateDiary`, `updateDiaryKeywords`, `computeStreak`, `eligibleDiaries` |
| 일기 분석 (감정·키워드) | `src/lib/ai/analyzer.ts`, `src/lib/emotions.ts` | `DiaryAnalyzer`, `activeAnalyzer`, `sampleAnalyzer` |
| 출석 및 연속 출석 | `src/lib/attendance.ts`, `src/lib/store.ts`, `src/routes/__root.tsx`, `src/components/AttendancePopup.tsx` | `judgeAttendance`, `computeAttendanceStreak`, `attendanceCloversForStreak`, `checkInToday`, `markAttendancePopupSeen` |
| 클로버·테마권 지급 및 차감 | `src/lib/catalog.ts`, `src/lib/store.ts`, `src/routes/rewards.tsx` | `ECONOMY`, `DIARY_TIERS`, `STREAK_REWARDS`, `TICKET_MILESTONES`, `addDiary`, `checkInToday`, `buy`, `purchasePersonalTheme` |
| 가구 구매·보유·상점 | `src/lib/catalog.ts`, `src/lib/store.ts`, `src/routes/shop.tsx`, `src/components/room/FurniturePreviewModal.tsx` | `PERSONAL_FURNITURE`(19), `PERSONAL_SHOP_FURNITURE`(16), `buy`, `requestInstallFurniture`, `canPurchaseInShopTheme`, `computeCloverShortage` |
| 가구 배치·이동·회전·보관·쿠션 | `src/lib/placement.ts`, `src/lib/store.ts`, `src/routes/personal-room.tsx`, `src/components/room/Room3D.tsx` | `setPlacements`, `findFreePlacementSpot`, `rotatePlacement`, `removePlacement`, `placeCushionOn`, `restoreFurnitureToInitial` |
| 테마 구매·해금·적용·미리보기 | `src/lib/catalog.ts`, `src/lib/store.ts`, `src/routes/personal-room.tsx`, `src/routes/shop.tsx` | `THEMES`, `isAvailableTheme`, `isPersonalThemeOwned`, `purchasePersonalTheme`, `applyPersonalTheme`, `resolvePersonalDisplayTheme` |
| 기본룸 색상 설정 | `src/lib/catalog.ts`, `src/lib/store.ts`, `src/routes/personal-room.tsx` | `ROOM_COLORS`, `basicRoomColor`, `setBasicRoomColor`, `resolvePersonalRoomColors` |
| 날짜별 개인룸 스냅샷 | `src/lib/store.ts`, `src/routes/calendar.tsx` | `snapshots`, `snapshotFor` |
| 로컬 저장·복원·마이그레이션 | `src/lib/store.ts`, `src/routes/__root.tsx` | `persist` (`webpiending-v1`, v15, `skipHydration: true`, `partialize`, `migrate`) |

---

## 3. 데이터 구조 분석 (영구 저장 vs 임시 상태)

### 3-1. 영구 저장 필요 상태 (현재 Zustand `persist` → 향후 Supabase DB)

| 상태 변수명 | 타입 | 초기값 | 역할 | 생성·수정 시점 | 관계 / 의존성 | DB 저장 필요 |
| --- | --- | --- | --- | --- | --- | --- |
| `clovers` | `number` | `150` | 개인 클로버 잔액 | 최초 지급, `checkInToday`, `addDiary`, `buy`, `drawFashion` | 출석·일기 원장, 가구 구매, 가챠 | **필수** (서버 권위) |
| `tickets` | `number` | `1` | 개인 테마 교환권 잔액 | 최초 지급, `addDiary`(누적 7/14/21/28일), `purchasePersonalTheme` | `claimedTicketMilestones`, `ownedThemes` | **필수** (서버 권위) |
| `initialGrantClaimed` | `boolean` | `true` | 신규 1회 초기 재화 지급 완료 여부 | 계정 생성/최초 체크인 | `clovers`, `tickets` | **필수** (가입 트리거로 대체 가능) |
| `theme` | `ThemeId` | `"basic"` | 현재 적용 중인 개인룸 테마 | `purchasePersonalTheme`, `applyPersonalTheme`, `changeTheme` | `ownedThemes` 포함 필수, `snapshots` 갱신 | **필수** |
| `ownedThemes` | `ThemeId[]` | `["basic"]` | 영구 보유한 개인룸 테마 목록 | `purchasePersonalTheme` | `THEMES`, 상점 잠금 해제 (`isShopThemeOwned`) | **필수** |
| `basicRoomColor` | `string` | `"white"` | 기본 테마 벽지·바닥 색상 ID (6종) | `setBasicRoomColor` | `theme === "basic"`일 때만 시각 적용 | **필수** |
| `owned` | `string[]` | `["bed","desk","chair"]` | 보유한 개인룸 가구 ID 목록 (테마 공용) | `buy`, 한정 보상(`checkInToday`) | `PERSONAL_FURNITURE`, `placements` | **필수** |
| `placements` | `Placement[]` | `basePlacements()` (침대·책상·의자) | 현재 개인룸 가구 배치(`uid, furnitureId, x, z, rot, y?, on?`) | `setPlacements` | `owned` 부분집합, 쿠션 `on`→침대/소파 `uid`, `snapshots` 갱신 | **필수** |
| `diaries` | `Diary[]` | `[]` | 개인 감정 일기 목록 | `addDiary`, `updateDiary`, `updateDiaryKeywords` | `diaryRewardDates`, `snapshots` | **필수** |
| `diaryRewardDates` | `string[]` | `[]` | 1일 1회 일기 기본 보상 지급 완료 날짜 원장 | `addDiary` (당일 첫 일기) | 삭제되어도 중복 지급 방지, `claimedTicketMilestones` 산정 기준 | **필수** |
| `claimedStreaks` | `number[]` | `[]` | 수령 완료된 연속 일기 마일스톤(7/14/21/28) | `addDiary` | `STREAK_REWARDS` 중복 지급 방지 | **필수** |
| `claimedTicketMilestones` | `number[]` | `[]` | 수령 완료된 누적 일기 테마권 마일스톤(7/14/21/28) | `addDiary` | `TICKET_MILESTONES` 중복 지급 방지 | **필수** |
| `attendance` | `Record<string, AttendanceRecord>` | `{}` | KST 날짜별 출석 기록(`date, clovers, streak, granted, popupSeen, at`) | `checkInToday`, `markAttendancePopupSeen` | KST 1일 1회 중복 방지, 연속 출석 계산 | **필수** |
| `snapshots` | `Record<string, RoomSnapshot>` | `{}` | 날짜별 개인룸 스냅샷(`date, theme, placements`) | `addDiary`(해당 날짜 미존재 시), `setPlacements`/`purchasePersonalTheme`/`applyPersonalTheme`(오늘 갱신) | 캘린더 과거 방 열람(`snapshotFor`) | **필수** |
| `characterLooks` | `Record<string, CharacterLook>` | `{ me: DEFAULT_LOOK }` | 사용자별 3D 캐릭터 외형 | `setMyLook` | 개인룸·공유룸 공통 캐릭터 | **필수** |
| `ownedFashion` / `fashionTickets` / `gachaHistory` | `string[]` / `number` / `GachaRecord[]` | `[]` / `0` / `[]` | 캐릭터 패션 보유·뽑기권·뽑기 이력 | `drawFashion` | 캐릭터 꾸미기·패션 뽑기 | **필수** (패션 연동 단계) |
| `limitedClaims` | `Record<string, LimitedClaim>` | `{}` | 한정 보상 지급 원장 (`date:rewardId`) | `checkInToday` | 한정 보상 중복 지급 방지 | **필수** |
| `pin` | `string \| null` | `null` | 일기장 잠금 PIN | `setPin` | `PinGate` (향후 서버 해시 또는 로컬 선택) | 선택(보안 정책 결정 필요) |
| `rewardEpochAt` / `personalEconomyV14Initialized` | `number \| boolean` | `undefined` / `true` | v13→v14 로컬 마이그레이션 기준점 | 로컬 마이그레이션 전용 | 기존 로컬 데모 호환용 | **불필요** (신규 DB 불필요) |

### 3-2. 임시 상태 (DB 저장 금지 — 메모리 / 컴포넌트 로컬 전용)

| 상태 변수명 | 위치 | 역할 | 비고 |
| --- | --- | --- | --- |
| `hydrated`, `unlocked`, `introSeen`, `pendingInstallId` | `src/lib/store.ts` (`partialize`에서 제외됨) | 세션 초기화, PIN 잠금 해제 여부, 인트로 확인, 상점→개인룸 1회 설치 전환 | 새로고침 시 초기화 |
| `previewTheme` | `src/routes/personal-room.tsx` | 미보유 테마 무료 미리보기 임시 ID | **절대 DB/localStorage 저장 금지** |
| `decorating`, `selected`, `pendingPlacement`, `initialPlacements`, `invOpen`, `themeOpen`, `confirmThemeId`, `ticketShortage` | `src/routes/personal-room.tsx` | 꾸미기 모드 편집 UI·모달 상태 | 편집 확정(`setPlacements`) 시에만 영구 반영 |
| `selectedTheme`, `filter`, `previewId`, `shortageInfo` | `src/routes/shop.tsx` | 상점 탭 선택·필터·3D 미리보기 모달 | 개인룸 적용 테마와 완전 분리 |

---

## 4. 핵심 비즈니스 정책 (실제 코드 기준)

### 4-1. 신규 사용자 초기 지급 (`src/lib/catalog.ts`, `src/lib/store.ts`)
- 초기 클로버: **150개** (`ECONOMY.startClovers = 150`)
- 초기 테마 교환권: **1장** (`ECONOMY.startTickets = 1`)
- 초기 보유 테마: `["basic"]`, 적용 테마: `"basic"`, 기본 방 색상: `"white"`
- 초기 필수 가구 3종(무료, 항상 1회 배치, 보관·삭제·중복 구매 불가, 이동·회전 가능): `bed`, `desk`, `chair`

### 4-2. 출석 및 연속 출석 보상 (`src/lib/attendance.ts`)
- 판정 시점: `__root.tsx` 마운트 후 `rehydrate` 직후 `checkInToday()` 1회 호출.
- 날짜 기준: **KST (`UTC+9`, `kstDateKey`)**, 1일 1회 중복 방지(`attendance[date]` 존재 시 `null`).
- 연속 출석 구간별 클로버:
  - 연속 1~7일: **10 클로버**
  - 연속 8~21일: **15 클로버**
  - 연속 22일 이상: **20 클로버**
- 하루 미출석 시 다음 출석에서 연속 일수 `1`로 초기화.
- `AttendancePopup`은 `attendance[today].popupSeen`만 조회하여 표시하며, 보상 지급은 UI에 의존하지 않음.

### 4-3. 개인 일기 작성·수정 및 보상 (`src/lib/catalog.ts`, `src/lib/store.ts`, `src/routes/diary.new.tsx`, `src/routes/diary.$id.tsx`)
- **작성**: 오늘 날짜(`dateKey()`)로만 작성 가능. 하루 여러 번 작성 가능.
- **수정**: 당일 작성한 일기(`d.date === dateKey()`)만 본문·기분점수(`1~10`) 수정 가능. **수정 시 보상 재지급 없음.**
- **1일 1회 기본 보상** (`diaryRewardDates` 원장으로 중복 차단 — 일기 삭제 후 재작성해도 재지급 금지):
  - 연속 1~7일: **24 클로버**
  - 연속 8~21일: **30 클로버**
  - 연속 22일 이상: **35 클로버**
  - 당일 두 번째 이상 일기: **0 클로버** (`ECONOMY.extraDiary = 0`)
- **연속 작성 마일스톤 보상** (`claimedStreaks`로 1회 제한):
  - 연속 7 / 14 / 21 / 28일 달성 시 각 **+20 클로버**
- **누적 작성일 테마권 보상** (`claimedTicketMilestones`로 1회 제한, 기준: `diaryRewardDates.length`):
  - 누적 7 / 14 / 21 / 28일 달성 시 각 **테마 교환권 +1장** (연속이 끊겨도 누적 유지)

### 4-4. 가구 구매 및 배치 정책 (`src/lib/catalog.ts`, `src/lib/placement.ts`, `src/lib/store.ts`, `src/routes/shop.tsx`)
- **가구 총 19종**: 필수 무료 3종(`bed`, `desk`, `chair`) + 상점 클로버 구매 16종(합계 **1,440 클로버**):
  - 50 클로버(8종): `sofa`, `roundtable`, `sidetable`, `lamp`, `rug`, `plant`, `frame`, `cushion`
  - 100 클로버(5종): `bookshelf`, `wardrobe`, `dresser`, `partition`, `fullmirror`
  - 180 클로버(3종): `vanity`, `indoortree`, `tvstand`
- **공통 소유 원칙**: 가구는 테마별 별도 구매가 아니며 `furnitureId` 단위로 1회 영구 소유(모든 해금 테마에서 스킨만 자동 전환, 중복 구매 불가).
- **미보유 테마 상점 제한**: 미보유 테마 탭에서는 썸네일·360° 미리보기만 허용, 가격 숨김, 구매/설치 버튼 비활성화 및 함수 레벨 차단(`canPurchaseInShopTheme`).
- **배치 불변식 (`setPlacements`)**:
  - 동일 `furnitureId` 중복 배치 방지.
  - 필수 3종(`bed`, `desk`, `chair`)은 항상 1회 존재 유지.
  - `cushion`은 `bed` 또는 `sofa` 위(`on` = 호스트 `uid`)에만 부착 가능하며, 호스트 보관 시 쿠션도 자동 보관함 복귀.

### 4-5. 테마 구매·해금·적용 및 무료 미리보기 (`src/lib/catalog.ts`, `src/lib/store.ts`, `src/routes/personal-room.tsx`)
- **공개 테마 5종**: `basic`(무료), `spring`/`summer`/`autumn`/`winter`(각 테마권 **1장**).
- **레거시 테마 3종**: `witch`, `princess`, `christmas`는 구매·적용 불가(과거 스냅샷 표시 전용).
- **구매**: 테마권만 사용 가능(클로버 불가), 최초 1회 차감 후 `ownedThemes`에 영구 추가 + 즉시 적용(단일 원자적 업데이트). 중복 구매·음수 잔액·미보유 직접 적용 차단.
- **무료 미리보기**: 테마권 0장이어도 미보유 테마 전체(실내·외부·가구 스킨) 미리보기 가능. 미리보기 중 가구 편집/배치 저장/방 색상 변경 차단 및 저장 데이터 일체 무변이.

### 4-6. 날짜별 개인룸 스냅샷 (`src/lib/store.ts`)
- `addDiary`: 해당 날짜 스냅샷이 없을 때 최초 1회 생성.
- `setPlacements`, `purchasePersonalTheme`, `applyPersonalTheme`: 오늘 날짜 스냅샷을 최신 `theme` + `placements`로 갱신.
- 과거 날짜 조회(`snapshotFor(date, snapshots)`): 해당 날짜 이하의 가장 최신 스냅샷 반환.

### 4-7. 정책 간 데이터 의존 관계
```text
[회원가입/최초 체크인] ──▶ profiles + user_wallets(150🍀, 1🎟️) + owned_themes('basic') + owned_furniture(3종) + placements(3종)
[출석 체크인(KST)] ──▶ attendance_records(UNIQUE user_id, date) ──▶ user_wallets.clovers 증가
[개인 일기 작성] ──▶ diaries ──▶ diary_reward_ledger(1일 1회) ──▶ clovers / streak_claims / ticket_milestone_claims ──▶ room_snapshots(최초 생성)
[가구 구매] ──▶ owned_themes 검증 + user_wallets.clovers 차감 ──▶ user_owned_furniture(UNIQUE user_id, furniture_id)
[테마 구매] ──▶ user_wallets.tickets 차감 ──▶ user_owned_themes(UNIQUE user_id, theme_id) ──▶ personal_rooms.active_theme_id + room_snapshots
[가구 배치/테마 적용] ──▶ personal_rooms / personal_room_placements ──▶ room_snapshots(오늘 갱신)
```

---

## 5. Supabase 백엔드 연동 제안 (Proposed Schema, RLS & RPC)

> **주의**: 아래 스키마는 현재 프론트엔드 코드 기준으로 **제안하는 설계**이며, 아직 실제 Supabase 프로젝트에 생성되지 않았습니다.

### 5-1. 제안 테이블 목록 및 핵심 제약 조건

1. **`profiles`** (1:1 `auth.users`)
   - `id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE`
   - `nickname text UNIQUE CHECK (char_length(nickname) BETWEEN 2 AND 12 AND nickname ~ '^[가-힣A-Za-z0-9_]+$')`
   - `character_look jsonb NOT NULL DEFAULT '{}'::jsonb`
   - `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`

2. **`user_wallets`** (1:1 `auth.users`, **클라이언트 직접 UPDATE 금지 — RPC 전용**)
   - `user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE`
   - `clovers integer NOT NULL DEFAULT 150 CHECK (clovers >= 0)`
   - `theme_tickets integer NOT NULL DEFAULT 1 CHECK (theme_tickets >= 0)`
   - `fashion_tickets integer NOT NULL DEFAULT 0 CHECK (fashion_tickets >= 0)`
   - `updated_at timestamptz NOT NULL DEFAULT now()`

3. **`personal_rooms`** (1:1 `auth.users`)
   - `user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE`
   - `active_theme_id text NOT NULL DEFAULT 'basic' CHECK (active_theme_id IN ('basic','spring','summer','autumn','winter'))`
   - `basic_room_color text NOT NULL DEFAULT 'white' CHECK (basic_room_color IN ('white','ivory','pink','lavender','sky','mint'))`
   - `updated_at timestamptz NOT NULL DEFAULT now()`

4. **`user_owned_themes`**
   - `user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`
   - `theme_id text NOT NULL CHECK (theme_id IN ('basic','spring','summer','autumn','winter'))`
   - `purchased_at timestamptz NOT NULL DEFAULT now()`
   - `PRIMARY KEY (user_id, theme_id)`

5. **`user_owned_furniture`**
   - `user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`
   - `furniture_id text NOT NULL`
   - `acquired_at timestamptz NOT NULL DEFAULT now()`
   - `PRIMARY KEY (user_id, furniture_id)`

6. **`personal_room_placements`**
   - `user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`
   - `uid text NOT NULL`
   - `furniture_id text NOT NULL`
   - `x double precision NOT NULL`, `y double precision NOT NULL DEFAULT 0`, `z double precision NOT NULL`
   - `rot double precision NOT NULL DEFAULT 0`
   - `on_uid text NULL`
   - `PRIMARY KEY (user_id, uid)`
   - `UNIQUE (user_id, furniture_id)` *(동일 가구 중복 배치 DB 레벨 차단)*
   - `FOREIGN KEY (user_id, furniture_id) REFERENCES user_owned_furniture(user_id, furniture_id)`

7. **`personal_room_snapshots`**
   - `user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`
   - `snapshot_date date NOT NULL` *(KST 기준)*
   - `theme_id text NOT NULL` *(과거 레거시 스냅샷 호환을 위해 `witch`/`princess`/`christmas` 포함 허용)*
   - `placements jsonb NOT NULL`
   - `updated_at timestamptz NOT NULL DEFAULT now()`
   - `PRIMARY KEY (user_id, snapshot_date)`

8. **`diaries`**
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`
   - `diary_date date NOT NULL` *(KST 기준)*
   - `score smallint NOT NULL CHECK (score BETWEEN 1 AND 10)`
   - `text text NOT NULL CHECK (char_length(trim(text)) > 0)`
   - `emotion text NOT NULL CHECK (emotion IN ('joy','calm','excited','sad','angry','tired'))`
   - `keywords text[] NOT NULL DEFAULT '{}'`
   - `selected_keywords text[] NOT NULL DEFAULT '{}'`
   - `summary text NOT NULL DEFAULT ''`
   - `analysis_source text NOT NULL CHECK (analysis_source IN ('sample','ai'))`
   - `created_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NULL`
   - Index: `(user_id, diary_date DESC)`

9. **`attendance_records`**
   - `user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`
   - `attendance_date date NOT NULL` *(KST 기준)*
   - `streak integer NOT NULL CHECK (streak >= 1)`
   - `clovers_granted integer NOT NULL CHECK (clovers_granted >= 0)`
   - `granted_items jsonb NOT NULL DEFAULT '[]'::jsonb`
   - `popup_seen boolean NOT NULL DEFAULT false`
   - `created_at timestamptz NOT NULL DEFAULT now()`
   - `PRIMARY KEY (user_id, attendance_date)`

10. **보상 중복 방지 원장 테이블**
    - `diary_reward_dates (user_id uuid, reward_date date, clovers_granted int, streak int, PRIMARY KEY (user_id, reward_date))`
    - `reward_milestone_claims (user_id uuid, kind text CHECK (kind IN ('diary_streak','ticket_cumulative','limited')), milestone_key text, created_at timestamptz, PRIMARY KEY (user_id, kind, milestone_key))`

### 5-2. RLS (Row Level Security) 적용 방향
- 모든 테이블에 `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;` 적용.
- 기본 조회 정책: `USING (auth.uid() = user_id)` (본인 데이터만 읽기 가능; `profiles.nickname` 중복 검사는 `check_nickname_available(p_nickname)` RPC로만 노출하여 전체 프로필 열람 방지).
- **쓰기 정책 분리**:
  - **직접 클라이언트 쓰기 금지 (SECURITY DEFINER RPC 전용)**: `user_wallets`, `user_owned_themes`, `user_owned_furniture`, `attendance_records`, `diary_reward_dates`, `reward_milestone_claims`.
  - **제한적 직접 쓰기 또는 RPC 권장**: `profiles`(닉네임·외형), `personal_rooms.basic_room_color`, `personal_room_placements`(필수 3종·보유 검증), `diaries`(작성은 보상 트랜잭션 때문에 RPC 권장, 당일 수정만 RLS `diary_date = (now() AT TIME ZONE 'Asia/Seoul')::date` 허용).

### 5-3. 서버 측 검증·트랜잭션·RPC 필수 기능

| 기능 | 권장 RPC 시그니처 | 서버 측 트랜잭션 및 검증 핵심 |
| --- | --- | --- |
| **신규 계정 초기화** | DB Trigger on `auth.users` INSERT | `user_wallets(150, 1)`, `personal_rooms('basic','white')`, `user_owned_themes('basic')`, `user_owned_furniture(3종)`, `personal_room_placements(기본 3종)` 1회 원자적 생성 |
| **출석 체크인** | `check_in_today()` | 서버 KST 날짜 산출 → `INSERT ... ON CONFLICT DO NOTHING` → 어제 기록 기반 연속일 계산 → `user_wallets.clovers` 가산 (동시 요청 멱등성 보장) |
| **일기 저장 + 보상** | `create_personal_diary(p_score, p_text, p_emotion, p_keywords, p_selected_keywords, p_source)` | 서버 KST 당일 날짜 강제 → `diaries` INSERT → `diary_reward_dates` ON CONFLICT로 당일 최초 여부 판정 → 연속일·누적일 계산 → 클로버/마일스톤/테마권 지급 → `personal_room_snapshots` 최초 생성 |
| **가구 구매** | `purchase_personal_furniture(p_furniture_id, p_theme_id)` | 서버 카탈로그 가격표 참조(클라이언트 가격 무시) → `p_theme_id` 보유 검증 → `user_owned_furniture` 중복 확인 → `SELECT ... FOR UPDATE`로 `user_wallets.clovers >= price` 확인 후 차감 + 소유 INSERT |
| **테마 구매 + 적용** | `purchase_personal_theme(p_theme_id)` | 공개 테마 4종 검증(레거시 차단) → `user_owned_themes` 중복 확인 → `SELECT ... FOR UPDATE`로 `theme_tickets >= 1` 확인 후 차감 + `user_owned_themes` INSERT + `personal_rooms.active_theme_id` 갱신 + 오늘 스냅샷 갱신 |
| **보유 테마 적용** | `apply_personal_theme(p_theme_id)` | `user_owned_themes` 보유 여부 검증(미보유 차단) → `personal_rooms.active_theme_id` 갱신 + 오늘 스냅샷 갱신 (0비용) |
| **배치 저장** | `save_personal_placements(p_placements jsonb)` | 보유 가구 여부·중복 `furnitureId`·필수 3종 존재·쿠션 호스트 검증 → `personal_room_placements` 교체 + 오늘 스냅샷 갱신 |

---

## 6. 기존 프론트엔드 연동 지점 정리

| 기존 함수 / 경계 | 파일 경로 | 입력 → 반환 | 현재 처리 | 향후 Supabase 연동 방식 & UI 처리 |
| --- | --- | --- | --- | --- |
| `authClient.*` | `src/lib/auth/client.ts` | 이메일/비번/닉네임 → `Promise<AuthResult>` | `pendingAuth` (`not_connected`) | `supabase.auth.*` + `profiles` 구현체로 `authClient`만 교체(UI 무수정). 로그인 성공 시 스토어 하이드레이션 트리거 |
| `activeAnalyzer.analyze` | `src/lib/ai/analyzer.ts` | `(text, score) → Promise<AnalysisResult>` | 규칙 기반 `sampleAnalyzer` | Edge Function 호출 구현체로 `activeAnalyzer` 교체 |
| `useStore.checkInToday` | `src/lib/store.ts` | `() → AttendanceRecord \| null` | 로컬 KST 계산 + `set()` | `supabase.rpc('check_in_today')` 호출 후 반환 레코드·`clovers`로 스토어 동기화; `AttendancePopup`은 기존대로 `popupSeen`만 참조 |
| `useStore.addDiary` | `src/lib/store.ts` | `(input) → AddDiaryResult` | 로컬 계산 + `set()` | `supabase.rpc('create_personal_diary', ...)` 비동기 래퍼 연결 → 반환 `diary, earned, rewards, ticketRewards, clovers, tickets`로 스토어 갱신 후 기존 완료 모달 표시 |
| `useStore.updateDiary` | `src/lib/store.ts` | `(id, { text, score }) → boolean` | 당일 확인 후 `set()` | `diaries` UPDATE (당일 RLS) → 실패 시 기존 에러 문구(`"오늘 쓴 일기만 수정할 수 있어요"`) 표시 |
| `useStore.buy` | `src/lib/store.ts` | `(furnitureId) → boolean` | 로컬 클로버 차감 + `owned` 추가 | `supabase.rpc('purchase_personal_furniture', ...)` 호출 → 성공 시 `clovers`/`owned` 갱신, 부족 시 `shortageInfo` 모달, 중복 시 무시 |
| `useStore.setPlacements` | `src/lib/store.ts` | `(placements) → void` | 필수 3종/쿠션 정규화 + `set()` | 로컬 낙관적 반영 + `save_personal_placements` RPC 저장(실패 시 롤백 및 토스트 안내) |
| `useStore.purchasePersonalTheme` | `src/lib/store.ts` | `(t: ThemeId) → ThemePurchaseResult` | 원자적 티켓 차감 + 보유 + 적용 | `supabase.rpc('purchase_personal_theme', { p_theme_id: t })` 호출 → 동일한 `ThemePurchaseResult` 규격(`ok` / `invalid` / `already_owned` / `insufficient_tickets`)으로 반환하면 **`personal-room.tsx` UI(확인 모달·부족 모달·미리보기 유지/종료·상점 즉시 잠금 해제)를 거의 수정 없이 연동 가능** |
| `useStore.applyPersonalTheme` | `src/lib/store.ts` | `(t: ThemeId) → boolean` | 보유 검증 후 `theme` 갱신 | `supabase.rpc('apply_personal_theme', { p_theme_id: t })` 호출 → 성공 시 `theme`/`snapshots` 갱신 |
| `useStore.setBasicRoomColor` | `src/lib/store.ts` | `(colorId) → void` | 로컬 `basicRoomColor` 갱신 | `personal_rooms.basic_room_color` UPDATE |

---

## 7. 권장 백엔드 개발 순서

| 단계 | 개발 목표 | 구현 대상 | 사전 완료 조건 | 프론트 연동 대상 | 핵심 검증 항목 & 완료 기준 |
| --- | --- | --- | --- | --- | --- |
| **Phase 1: 인증·프로필·초기화** | 계정 체계 및 신규 사용자 초기 상태 자동 생성 | Supabase Auth(이메일·Google), `profiles`, `user_wallets`, `personal_rooms`, `user_owned_themes`, `user_owned_furniture`, `personal_room_placements`, 가입 트리거, `check_nickname_available` | Supabase 프로젝트 생성 | `src/lib/auth/client.ts` | 가입 직후 150🍀·1🎟️·기본 테마·필수 가구 3종 자동 생성, 닉네임 중복 차단, RLS 격리 확인 |
| **Phase 2: 초기 로드 & 출석** | 로그인 후 전체 개인룸 상태 로드 및 KST 출석 보상 | 초기 bootstrap 쿼리/RPC, `attendance_records`, `check_in_today()`, `mark_attendance_popup_seen()` | Phase 1 | `src/routes/__root.tsx`, `src/lib/store.ts` | 새로고침/재로그인 시 상태 복원, KST 당일 중복 출석 차단, 연속 1~7/8~21/22+ 구간 정확 지급 |
| **Phase 3: 일기·보상 원장** | 일기 CRUD, 1일 1회 보상, 연속·누적 마일스톤 | `diaries`, `diary_reward_dates`, `reward_milestone_claims`, `create_personal_diary()`, 당일 수정 RLS | Phase 2 | `diary.new.tsx`, `diary.$id.tsx`, `calendar.tsx`, `rewards.tsx` | 30일 시뮬레이션 시 정확히 1,593🍀·5🎟️, 당일 2회 작성 0🍀, 수정 시 재지급 없음, 삭제 후 재작성 중복 차단 |
| **Phase 4: 가구 상점·배치·스냅샷** | 가구 구매 트랜잭션, 배치 불변식, 날짜별 스냅샷 | `purchase_personal_furniture()`, `save_personal_placements()`, `personal_room_snapshots` | Phase 1~2 | `shop.tsx`, `personal-room.tsx`, `calendar.tsx` | 클로버 음수/중복 구매 차단, 필수 3종 유지, 쿠션 호스트 검증, 과거 날짜 스냅샷 조회 |
| **Phase 5: 테마 구매·해금·적용** | 사계절 테마 구매·보유·적용 및 상점 잠금 해제 | `purchase_personal_theme()`, `apply_personal_theme()`, `personal_rooms.basic_room_color` | Phase 4 | `personal-room.tsx`, `shop.tsx` | 테마권 1장 원자적 차감, 연타 중복 차감 0건, 미보유 직접 적용 차단, 해금 직후 상점 탭 잠금 해제, 무료 미리보기 시 DB 호출 0건 |
| **Phase 6: AI 분석 & 패션(선택)** | 실 AI 일기 분석기 및 패션 뽑기 서버 이관 | Edge Function(`analyze-diary`), `draw_fashion()` RPC | Phase 3 | `src/lib/ai/analyzer.ts`, `gacha.tsx` | 규칙 기반 분석기와 동일한 `AnalysisResult` 스키마 반환 |

---

## 8. 기존 기능 보호 및 협업 주의사항

### 8-1. 반드시 유지해야 하는 기존 기능·디자인
- 기본·봄·여름·가을·겨울 5종 테마의 3D 실내/외부 디자인, 봄 피크닉·연못·봄바람(70초/8초), 여름 해변 소품·파도, 가을 숲, 겨울 마을·강설, 19종 가구 모델·충돌·상판 높이.
- 무료 미리보기(`previewTheme`) 중 **DB 쓰기 호출 0건** 및 저장 데이터 무변경 원칙.
- 기본룸 6색상(`basicRoomColor`)과 사계절 테마 간 반복 전환 시 조명·색상 복원.
- 레거시 테마(`witch`, `princess`, `christmas`)는 신규 구매/적용 차단 상태 유지, 과거 스냅샷 조회 시에만 렌더링.
- **공유룸 데이터 격리**: 개인 `user_wallets`/`ownedThemes`/`placements`/`diaries`는 공유룸 테이블과 절대 혼합하지 않음(공유룸은 추후 별도 공통 PRD로 설계).

### 8-2. 코드 분석 중 발견된 개선 필요 사항 (이번 단계에서는 미수정 — 연동 시 반영 권장)
1. **날짜 기준 불일치 (`dateKey()` vs `kstDateKey()`)**:
   - 출석(`checkInToday`)은 KST(`kstDateKey`)를 사용하지만, 개인 일기(`addDiary`, `updateDiary`)와 개인룸 스냅샷(`setPlacements`, `purchasePersonalTheme`, `applyPersonalTheme`)은 브라우저 로컬 시각(`dateKey`)을 사용함.
   - **권장**: 백엔드 연동 시 모든 날짜 판정을 서버 `Asia/Seoul` (KST) 기준으로 통일.
2. **`updateDiaryKeywords` 당일 검증 부재**:
   - `src/routes/diary.$id.tsx`에서는 UI로 당일(`isToday`)만 키워드 변경을 허용하지만 `store.ts`의 `updateDiaryKeywords` 자체에는 날짜 검증이 없음. 백엔드 RLS/RPC에서 당일 검증을 명시할 것.
3. **`buy(furnitureId)`의 상점 테마 컨텍스트 미전달**:
   - 현재 `shop.tsx`의 `canPurchaseInShopTheme`가 미보유 테마 탭 구매를 UI에서 차단하고, `store.ts`의 `buy(id)`는 `furnitureId`만 받음. 백엔드 RPC 연동 시 `p_theme_id`를 함께 전달해 서버에서도 미보유 테마 탭에서의 구매 요청을 차단하는 것을 권장.
4. **로컬→서버 마이그레이션 고려**:
   - 기존 로컬 `webpiending-v1` 사용자를 위한 초기 동기화 정책(로컬 데이터 무시 후 신규 DB 시작 vs 1회 이관)은 백엔드 오픈 전 팀 합의로 결정 필요.
