<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Project rules
- Subdirectories may have their own AGENTS.md (e.g. src/components/room) — read it before changing files there.
- All demo data lives in a persisted zustand store (src/lib/store.ts, localStorage, skipHydration + rehydrate in __root) — keeps the demo fully client-side until a real backend is added.
- 3D rooms render only via RoomView (lazy + ClientOnly) — three.js must never be imported during SSR.
- Exclude src/components/room from the development source-injection transform in vite.config.ts — DOM data-tsd-source attributes crash R3F when model props update; keep tagging enabled elsewhere.
- Diary analysis goes through the DiaryAnalyzer interface in src/lib/ai/analyzer.ts — swap activeAnalyzer to connect a real AI without touching UI.
- Furniture placement rules (floor/flat/top, surface snapping, collision) live in src/lib/placement.ts and are driven by catalog data — new items only need a FurnitureDef entry.
- Character walking uses grid A* in src/lib/pathing.ts with floor furniture as obstacles; seatable furniture is listed in SEATS in Room3D.tsx — new seats need only an entry there.
- Themes are owned permanently via ownedThemes (personal room); shared rooms must keep their own owned/applied theme lists. Store schema changes bump persist version with a migrate step — never reset user data.
- Character looks are per-user (characterLooks keyed by user id) with fashion data in src/lib/character.ts; every swappable part in Character.tsx is wrapped in a keyed group — so looks follow the user to every room, and swapping parts remounts instead of patching R3F objects (dev source attrs crash on patch).
- Shared-room diaries/comments are flat roomId-tagged rows (sharedDiaries/sharedComments) with author ids, dated in KST via kstDateKey; ownership checks live in store actions — maps 1:1 to future DB tables + RLS.
- Shared-room wallet/furniture/themes live in sharedRoomStates[roomId], perms in sharedPerms[roomId][userId], diary rewards in the sharedRewards ledger (key roomId+userId+KST date); rules are pure functions in src/lib/sharedRoom.ts — so they can move to server functions unchanged and never mix with personal balances.
- Personal login attendance is judged once per KST date in __root after rehydrate (checkInToday), rules are pure in src/lib/attendance.ts and records live in attendance[date]; the popup only reads popupSeen — so granting never depends on UI and can move to a server function.
- Personal diary rewards: base pay deduped by the diaryRewardDates ledger (not by existing diaries), streak tiers paid once via claimedStreaks, undecided fashion rewards recorded in pendingStreakFashion — achievement and item delivery stay separate so items can be paid exactly once later.
- Fashion draw rules are pure in src/lib/gacha.ts (performDraw) and the store's drawFashion saves deduct+grant+history in one update before any animation — so draws stay all-or-nothing and can move to a server function unchanged.
- Seasonal monthly limited rewards are registry rows in src/lib/limitedRewards.ts, paid once via limitedClaims ledger (date:rewardId) — lets items be added later and paid late without double pay.
- Limited items carry a flag in catalog data (fashion acquisition "limited", FurnitureDef.limited) and lists filter with visibleFashion / isFurnitureVisible — so unowned limited items never appear, and future limited items need only a catalog row.
- Shared rooms run with SHARED_ECONOMY_ENABLED=false in src/lib/sharedRoom.ts: free basic furniture with per-kind caps (SHARED_FURNITURE_LIMITS), free per-room color (SharedRoomState.color), decorate-only perms; old wallet/ledger/theme data stays stored but unused — so the economy can be revived or migrated without data loss.
- Shared-room expansion levels live in ROOM_LEVELS (src/lib/sharedRoom.ts); rooms grow toward +x/+z from the fixed back-left walls via RoomBounds passed to Room3D/pathing/placement — so saved furniture coordinates never change.
- Shared-room co-op quest rules are pure in src/lib/quests.ts; only earned badges (sharedBadges[roomId]) and observed member lists per KST date (sharedMemberDays) are stored, progress is recomputed — so badges are permanent and no past membership is ever guessed.
- Account screens (login/signup/nickname/reset-password) call only authClient in src/lib/auth/client.ts; input rules are pure in src/lib/auth/validation.ts — swap the authClient implementation for real auth later without UI changes, and the placeholder never fakes success.
