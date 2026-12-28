# Kill Team: Chibi Ops (`杀戮小队：战棋对弈`) — Design Brief (v2 Dual-End Commercial & Competitive Edition)

## Core Player Experience
- **Tabletop authenticity first**: 100% authentic Warhammer 40K Kill Team 3E / Armageddon rules (`Conceal` vs `▲ 交战 (Engage)`, `Heavy/Dash`, `Vantage` `▲ 2F` breaking Light-cover Conceal with auto-cover saves, `Obscured`, `Brutal` parry-restriction, Nobz `Might Makes Right` `1D6`/`+1D3` & 8 official ploys, `LotD` Manifestation Reserves, `Counteract`, `TP1 +1/+1 CP` -> `TP2+ +1/+2 CP` catch-up).
- **《象棋手游》/《皇室战争》streamlined entry + progressive depth**: 3-second **`⚡ 快速开战`** for instant mobile/WeChat/Web play using smart recommended presets, paired with collapsible **`🔧 进阶配装与战术整备`** exposing full KT3E weapons, 4 EP equipment, starting orders, Dual D6 Map/Crit-Op roll-off, Tac Ops, Primary Op bets, and LLM Commander for tabletop veterans.
- **Zero-friction digital pacing & zero pay-to-win progression**: Sustainable Commander `Lv.1 ~ Lv.30` progression, 3-Stage interactive Bootcamp, Daily 3-Win Supply Chest (`每日三胜战备箱`), 3 Free + 6 Gold-Unlockable Kill Teams, and procedural Cosmetics (Team Colorways, Glass Pedestals, Combat VFX/Dice, Map Themes) with **0% gameplay balance impact** and **0 KB external binary asset bloat**.

## KEEP (Non-Negotiable Pins)
- **2.5D Non-Occluding Chibi Miniatures**: Chibi standees with translucent non-occluding glass pedestals (`centerAlpha <= 0.22`), exact `getBaseEllipsePx(baseSize)` tabletop collision footprints (`25mm` / `28mm` / `32mm` / `40mm` / `60x35mm`), bottom `脚下区域透视条`, Imperial Winged Skull crests + Purity Wax Seals, and multi-floor `2.5D / 1F / ▲ 2F / Debug` views.
- **Full 8-Faction / 9-Roster & 9-Killzone Content Baseline**: All 9 playable rosters (`aod_intercession`, `sw_wolf_scouts`, `ork_kommandos`, `sw_strike_pack`, `pm_bubonic`, `admech_clade`, `tau_pathfinders`, `lotd_spectral`, `ork_nobz_mob`), 9 Killzone maps (`volkus`, `gallowdark`, `fenris_rig`, `armageddon`..`armageddon_6`), Dual D6 Roll-off, 4 EP shared+faction equipment, Chess/Go 3-stage clock (`1m+3m+10s`), Kyu/Dan ELO (`9级` ~ `九段`), 3 Tactical Endgame Puzzles, and optional LLM Commander.
- **Locked Team Transparency & AI Variety**: Locked teams ALWAYS allow full Unit Datacard & Faction Ploy inspection (`先看图鉴再解锁`) and remain usable by AI opponents & fixed Endgame Puzzles from Match 1.
- **Dual-End Web + WeChat Mini-Program Parity**: Unified `src/platform/` abstraction supporting Web Browser (`dist/`), Offline Single-File (`release/kill-team-pixel-standalone.html`), WeChat Mini-Program (`wechat-miniprogram/` `<web-view>` shell `< 120 KB`), and WeChat Mini-Game bridge (`wechat-minigame/` `< 4 MB`).
- **Regression & Shift-Left Gate**: All Vitest gameplay/rules, platform SDK, progression, tactical snap, threat telemetry, smart combat dice, compact datacard/glossary, and mutation assertions preserved & green, plus `oxlint --deny-warnings` (`0` warnings, `0` errors) and `scripts/lint-game-invariants.mjs` (**41 rules**: `INV-01..25` + `WX-01..16`) enforced on every `npm run lint` and `npm run build`.

## AVOID
- **20-knob mandatory onboarding wall**: Never dump new players into multi-screen weapon/EP/Tac-Op forms when clicking Quick Play; advanced KT3E setup must use progressive disclosure (`🔧 进阶配装与战术整备`).
- **Pay-to-win or hitbox drift**: Never attach stat bonuses, range tweaks, or altered base radii to Commander Levels, Team Unlocks, Skins, Pedestals, or Map Themes; never raise pedestal center fill alpha above `0.22`.
- **Dark-pattern timers or instant-resign farming**: No multi-hour chest unlock countdowns; resigning on TP1 before scoring VP or resolving combat awards `0 🪙 / 0 XP`.
- **Hardcoded content counts**: Never hardcode stale counts like `"3 张战区地图"` or `"6 阵营 / 7 队"` in UI copy — always read `KILLZONES.length`, `FACTION_GROUPS.length`, and `ALL_ROSTERS.length`.
- **Raw platform globals outside `src/platform/`**: Never call `localStorage`, `sessionStorage`, `AudioContext`, `webkitAudioContext`, or `fetch('/api/...')` directly in UI, data, or engine modules; never use `100dvh` in CSS without a preceding `100vh` fallback or omit `--kt-capsule-pad-right` on topbars.
- **Phantom/fallback zone badges & stale banners**: Never fall back non-mine zone tokens (`manifestation`, etc.) to `电磁诡雷`; always clear `aiBanner` once combat modals or AI turns hand control back to the player.
- **Layout-shifting drawers & grid blowout**: Opening `⚙️ 交互` MUST float above the command deck without resizing or jumping the battlefield canvas; `.battle-main-grid` center column must retain `minmax(0, 1fr)` / `min-width: 0` so `120%+` zoom never blows out controls.
- **Disabled buttons without explanation & terminology drift**: Always explain *why* an action/parry button is disabled (`Brutal`, out of range, `▼ 隐蔽`, `0 EP`); always call the active stance **`▲ 交战 (Engage)`** (never `▲ 进攻`).

## UX Visual Budget & 4-Bucket HUD Contract (v2)
1. **Home Hub Navigation Budget**: Strictly **1 Persistent Top Account Bar** (Avatar, Nickname/Auth status, `Lv.X` + XP bar, `🪙 Gold`, Kyu/Dan Rank badge, compact settings/library cluster respecting `--kt-capsule-pad-right` & `--kt-safe-top`) + **4 Primary Tabs** (`⚔️ 对战大厅` / `🎓 新兵训练营 & 残局` / `🛡️ 军械库与涂装商店` / `🏅 指挥官生涯 & 账号`). Never stack 8–9 topbar buttons in a wrapping row.
2. **In-Battle 4-Bucket Information Architecture**:
   - **Must Show**: Compact top mission/VP/CP/TP scoreboard + `MatchClockPill` (padded for WeChat capsule), dominant center 2.5D Killzone Canvas (`>= 45%` desktop viewport area, single reading spine), active operative summary + primary command deck (`移动`, `💨 冲刺`, `冲锋`, `射击`, `近战`, `姿态`, `结束激活`).
   - **Contextual**: Deployment preset bar, Strategy Ploy strip, `▲ 2F(+1.5")` climb selector (hidden during `dash`), `Counteract` banner, and inline `ShootingModal` / `MeleeModal` Firefight Ploy chips (with inline effect summary text).
   - **On Demand**: Floating `⚙️ 交互` popover (non-layout-shifting), `OperativeDetailModal`, `CodexModal`, `TacticalLibraryModal`, `AccountAuthModal`.
   - **Hidden / Diegetic**: Offscreen-cached palette skins, decorative glass pedestal rims, `BattleParticlePool` hit/weather particles (60fps active -> 10fps idle), and `ZzFX` procedural audio cues.
3. **Typography & Contrast Floor**: Clean sans-serif stack (`PingFang SC` / `Microsoft YaHei UI` / `Noto Sans SC`, zero unintended `SimSun`/`Songti` serif fallback), primary UI/rule copy `>= 12px` with `>= 4.5:1` WCAG contrast, and non-blocking spotlight overlays (`pointer-events: none` on dimming mask).

## After Play (2026-12-21 Playtester Audit Fixes — Preserved Baseline)
1. Fix phantom `电磁诡雷` zone chips (`manifestation` beacons labeled properly).
2. Fix `aiBanner` clearing on modal close/cancel and player handover.
3. Promote `💨 冲刺 Dash` directly onto the main command deck; convert `⚙️ 交互` tray into a non-shifting floating popover; allow opening `⚙️ 交互` when operative has 0 AP unique actions (`别磨蹭了!`).
4. Fix `120%` zoom viewport centering & `.battle-main-grid` `minmax(0, 1fr)` width containment + larger center board share on `1440x900`.
5. Support clicking friendly/enemy operatives in the left squad panel while targeting (`buff_ally` / `heal_ally` / `shoot` / `fight` / `scan_enemy`).
6. Hide `▲ 2F(+1.5")` floor selector when `actionMode === 'dash'`; clarify `Brutal` parry-lock labels & Riled mutual-exclusion tooltips; filter ranged-only universal ploys (`压制火力校准`) out of `MeleeModal`; add inline ploy summary text in combat chips.
7. Restrict Nobz Boss gear (`老大战旗`/`焊铁重甲`/`咬人史古格`/`技霸特改`) away from Grots; differentiate `nobz_waaagh_bash` Boss Kultur from `WAAAGH!` Strategy Ploy; unify `▲ 交战` copy and fix `Killa Boss` passive & `Counteract` AI log wording.

## v3 / v3.5 Standalone Game Engine & Mobile Tactile Architecture (Pure Engine Layers & Direct Spatial Client)
- **4-Layer Engine Pipeline**: Strictly separate **`规则内核 (src/engine/*)` → `动画导演队列 (src/game/director.ts)` → `镜头与手势/磁吸控制器 (src/game/camera2d.ts, src/game/spatialInput.ts & src/game/tacticalSnap.ts)` → `场景管理器 (Locked Viewport Canvas Scenes)`**. Every module under `src/game/` MUST remain **100% pure TypeScript** with zero `window.`, `document.`, `navigator.`, `localStorage`, `cosmetics`, or React imports so the exact engine runs natively on both Web Canvas and WeChat Mini-Game.
- **Direct 1-Thumb Spatial Manipulation (*Fire Emblem Heroes / Into the Breach* style)**:
  - Selecting a ready operative immediately displays reachable move/dash boundaries, magnetic tactical snap anchors (`computeTacticalSnapAnchors` / `quantizeAndSnapMovePoint`), and attackable enemy reticles directly on the board without forcing players to click bottom HTML mode buttons first.
  - Tap/drag open ground directly to move (automatically promoting to `3"` Dash after moving if AP remains; mouse commits in 1 click, touch stages a translucent ghost + `✓ 移至此` confirm ring on 1st tap and commits on 2nd tap within `1.8"`).
  - Tap an enemy directly to Fight (within `1"`), Shoot (auto-flipping `Conceal -> ▲ 交战` at full AP when needed), Charge, or pop a radial dual-choice ring when both Shoot and Charge are legal.
- **On-Board Live Combat Choreography + Compact Bottom Duel Dice Dock**:
  - Replace full-screen blocking HTML combat modals with live on-board tracers, melee slashes, knockback recoil, floating damage popups, and a compact bottom `OnBoardDuelDock` (`overflow-y: auto`, wrapping `.duel-tactical-strip` & `.pixel-dice-row`, ranged melee-ploy exclusion).
  - Spring-damped `Camera2D` duel framing (`focusCameraOnDuel`) zooms smoothly (`1.16x–1.52x`) and shifts `targetY` southward (`+2.4"`) so both duelists remain clearly framed in the **open upper-72% of the viewport** above the bottom dice dock, paired with quadratic trauma screen-shake (`<= ±0.45"`) and `0.025s–0.12s` hit-stop impact freeze.
  - `BattleDirector` diffs `prev -> next` `GameState` transitions to play smooth `0.28s–0.46s` (`<= 0.55s`) cubic-eased locomotion hops for both player and AI operatives (eliminating 0ms AI teleports) with instant `skipActiveDirectorClips()` fast-forward for zero soft-lock.
- **Locked-Viewport Zero-Scroll Game Client & Mobile Anti-Clipping (`INV-23`)**:
  - Lock the client shell to `100vw × 100dvh` (preceded by `100vh` fallback) with `overflow: hidden` and a live 60fps Canvas Camp Diorama main menu so the experience feels like a native standalone tactical game rather than a scrollable HTML webpage.
  - On portrait mobile (`@media (max-width: 639px)`), cover-zoom the board (`computeMobileCoverZoom` / `boardViewFocusedAtInches`), hide redundant topbar/bottom action buttons, and portal `.interact-tray` as `position: fixed` outside `.battle-action-panels` so specialist skills & wargear cards never clip.

## v4 Dark Tactical Terminal, `1:1` Token Renderer, Real-Time Telemetry & 3-Form-Factor Split-Screen (`INV-25`)
- **Dark Tactical Terminal 4-Tab Zero-Chest Lobby (`src/components/SetupScreen.tsx`)**: Removes noisy daily chest banners (`每日三胜战备箱` / `toggle-daily-chest-btn`) from the lobby hero in favor of clean obsidian terminal framing with focused **`开始对战`** and **`好友 / 自定义对局`** CTAs.
- **Default `1:1` Top-Down Token Renderer + Real-Time Threat Telemetry + Smart Decision-Only Dice**:
  - `src/renderer/tacticalTokenRenderer.ts` renders clean Killzone geometric legend terrain (`drawLegendKillzoneTerrain`) and true-scale exact-mm-base top-down discs (`drawTacticalTokenOperative`, `readSavedPieceRenderStyle` defaulting to `'token'`) with a live toggle back to 2.5D Chibi standees.
  - `src/game/threatTelemetry.ts` (`computeSpotThreatTelemetry`) and `src/game/smartCombatDice.ts` (`evaluateShootingDecisionStep`, `evaluateMeleeDecisionStep`) join the pure TypeScript `src/game/` engine suite (`INV-21`: 6 pure modules with zero DOM/React/Storage/Platform/Cosmetics coupling), powering live firing-lane/threat lines on `BattlefieldCanvas` and smart auto-advancing dice sequences on `OnBoardDuelDock` that pause only when a human player faces a genuine tactical decision.
- **3-Form-Factor Responsive Split-Screen (`src/components/TacticalSplitPane.tsx`, `src/App.tsx`, `src/index.css`)**:
  - **WeChat Portrait Phone (`<= 639px`)**: Compact single-column mobile HUD + floating bottom `OnBoardDuelDock`.
  - **Foldable 2-Pane (`@media (min-width: 640px) and (max-width: 1079px)`)**: Live board left + `TacticalSplitRightPane` right (compact `<KtOperativeCard />`, inline tactical actions/ploys, and `is-embedded` duel dock with zero board occlusion).
  - **Desktop 3-Pane Command Workbench (`@media (min-width: 1080px)`)**: Adds `TacticalSplitLeftPane` (Crit/Tac Op暗牌, clickable Blue/Red squad status table, and live tactical battle feed) flanking the dominant center Killzone canvas.


