# AGENTS.md — Kill Team: Chibi Ops (`杀戮小队：战棋对弈`)

This repository contains the complete, self-contained dual-platform web & WeChat tactical board game **Kill Team: Chibi Ops (`杀戮小队：战棋对弈`)**, built with React 19 + TypeScript + Vite + HTML5 3x Retina Canvas (with a zero-dependency Preact single-file bundle in `release/kill-team-pixel-standalone.html`, a lightweight `< 120 KB` WeChat Mini-Program WebView shell in `wechat-miniprogram/`, and a WeChat Mini-Game Canvas adapter in `wechat-minigame/`).

## Recommended Codex Model & Reasoning Configuration
- **Model**: `gpt-6.2-sol` (Codex Sol 6.2)
- **Reasoning Effort**: `high` (`-c model_reasoning_effort="high"`)

## Core Game Capabilities Synced in This Codebase (v2)
1. **4-Tab Competitive Home Hub & Account Ecosystem (`src/components/SetupScreen.tsx`, `src/components/TopAccountBar.tsx`, `src/components/AccountAuthModal.tsx`, `src/components/ArmoryAndShopPanel.tsx`, `src/components/BootcampAndPuzzlesPanel.tsx`, `src/components/CommanderCareerPanel.tsx`, `src/data/commanderProgression.ts`, `src/data/matchmaking.ts`)**:
   - **Persistent Top Account Bar** with WeChat capsule safe-area clearance (`--kt-capsule-pad-right`, `--kt-safe-top`), Commander Level (`Lv.1`–`Lv.30`), Gold (`🪙`), Kyu/Dan ELO rank (`9级` ~ `九段`), and Account/Cloud Sync trigger.
   - **One-Tap Quick Play (`⚡ 快速开战`)** + **Daily 3-Win Supply Chests (`每日三胜战备箱`, `+80 / +120 / +200 🪙`)** + collapsible **`🔧 进阶配装与战术整备`** preserving the full 2-step KT3E pre-battle configurator (weapon loadouts, faction relics, initial `Conceal` / `Engage` stance, 4 EP shared/faction equipment, dual D6 map & Crit Op roll, manual Tac Op & Secret Primary Bet, 3-stage Chess/Go clock presets, Same-Screen 2P Hotseat, and 4-digit Room Invite PVP).
   - **3-Stage Interactive Bootcamp (`新兵训练营`, `src/data/bootcamp.ts`)** teaching stealth cover/dash, 2F Vantage & 4-step dice, and melee/objective capture (`+600 🪙 + 300 XP + pedestal_aquila_gold` first-clear rewards + veteran skip), alongside **3 Chess-Style Tactical Endgame Puzzles (`实战残局闯关`)**.
   - **Lv.1–30 Commander Progression & Gold Economy**: Fair progression with milestone Gold, Lv.30 prestige overflow (`200 XP -> +50 🪙`), TP1 instant-resign anti-farm guard, `KT2-<base64url>.<fnv1a>` tamper-checked offline sync codes, and monotonic union cloud profile merging.
2. **8 Warhammer 40K Factions / 9 Official Rosters & Zero-P2W Cosmetics (`src/data/factions.ts`, `src/data/cosmetics.ts`, `src/renderer/pixelSprites.ts`, `src/renderer/particleVfx.ts`)**:
   - **9 Playable Rosters** across **8 Factions**: 3 free starters (`aod_intercession`, `sw_wolf_scouts`, `ork_kommandos`) + 6 Gold-unlockable rosters (`sw_strike_pack`, `pm_bubonic`, `admech_clade`, `tau_pathfinders`, `lotd_spectral`, `ork_nobz_mob`), all inspectable with full Datacards & Ploys prior to unlock.
   - **100% Zero Pay-to-Win Visual Customization**: 17 Team Skins (`bakeSkinTintedCanvas`), 6 Translucent Glass Miniature Pedestals (strictly `centerAlpha <= 0.22`), 5 Combat VFX & Dice Skins, 4 Stylized Map Themes (`mapThemeId` keyed into static terrain cache), 8 Commander Avatars, and a 160-particle Zero-GC `BattleParticlePool`.
3. **Authentic KT3E Per-Turn CP Supply, Multi-Ploy Stacking & 9 Killzones (`src/engine/gameLogic.ts`, `src/data/missions.ts`, `src/components/CombatModals.tsx`, `src/components/BattlefieldCanvas.tsx`)**:
   - Explicit CP supply every Turning Point (TP1 `+1 CP` each; TP2–4 `+1 CP` Initiative / `+2 CP` Non-Initiative catch-up), simultaneous Strategy & Firefight Ploy stacking, and **9 Killzone Maps** (Volkus, Gallowdark, Bheta-Decima + 6 Armageddon Killzones) with active `1F / 2F` two-story buildings, translucent glass bases (`getBaseEllipsePx`), automatic 1F X-Ray cutaways, and 4-mode layer viewer.
   - **3-Stage Competitive Chess/Go Clock (`src/App.tsx`)**: Per-step clock + reserve bank + mandatory `10s` Blitz (`快棋读秒`) countdown once reserve expires.
4. **Dual-Platform Web + WeChat Architecture (`src/platform/**`, `server/apiMiddleware.ts`, `wechat-miniprogram/**`, `wechat-minigame/**`)**:
   - Unified `src/platform/` runtime abstraction (`env`, `storage`, `apiClient`, `auth`, `audio`, `viewport`, `share`) with zero raw `localStorage`/`AudioContext`/hardcoded `/api/` `fetch` outside `src/platform/`.
   - Shared `server/apiMiddleware.ts` providing Guest/Web Account/WeChat `wxTicket` auth (scrypt + burn-on-read 60s ticket), monotonic union cloud profile sync (`/api/profile/*`), and TTL-pruned 4-digit PVP rooms (`/api/rooms/*`).
   - Lightweight WeChat Mini-Program shell (`wechat-miniprogram/`, `~13 KB` < `120 KB` target) and WeChat Mini-Game adapter (`wechat-minigame/`).
5. **Shift-Left Engineering Gates & Post-Build Release Verification (`scripts/lint-game-invariants.mjs`, `scripts/verify-release-system.mjs`)**:
   - **40 Automated Shift-Left Rules (`INV-01..24` + `WX-01..16`)** enforced on every `npm run lint` and `npm run build` (stance terminology, zone token fallback, 100% HD sprite coverage, Zero-P2W isolation, pedestal `centerAlpha <= 0.22`, cross-file price/unlock parity, zero leaked internal identifiers in Chinese UI copy, tutorial overlay anti-occlusion clamping, dead-operative cleanup & reserve-safe firefight handover, combat modal external tutorial docking & Bootcamp winner progression, KT3E multi-rule combination guards for Heavy/Obscured/Brutal/Blast+Torrent/Guard-Stun/Hatchway-1"/Counteract, progression/economy O(1) Lv.30 prestige overflow + NaN-safe settlement/anti-farm/ELO + strict KT2 checksum, single floating AI toast without duplicate `chatBubble` + `position: absolute|fixed` transient overlays, pure TypeScript game engine layers `camera2d.ts`/`director.ts`/`spatialInput.ts`/`tacticalSnap.ts` with zero DOM/React/Storage/Cosmetics coupling, standalone game client architecture locking `#root`/`body` viewport + `OnBoardShootingDock`/`OnBoardMeleeDock` + `SceneTransitionCurtain` + `CampDioramaCanvas`, mobile smart cover zoom + tactical snap wiring + `@media (max-width: 639px)` HUD anti-clutter + viewport-fixed `.interact-tray` escaping `.battle-action-panels` + `OnBoardDuelDock` anti-squeeze & ranged melee-ploy exclusion, compact killteam.cn datacards + 100% `WeaponRuleKey` zero-emoji glossary + cross-modal `<KtOperativeCard>`/`<KtRuleFocusCard>` adoption, CSS `vh` before every `dvh`, mobile `.topbar-row-1` capsule-padding preservation, mobile `.battle-status-panels`/`.battle-action-panels` safe-area `max-height`, modal backdrop `--kt-safe-top` + `--kt-capsule-bar-h` clearance, `canvasFactory`, WeChat manifest/JS checks, zero Node leaks in client SDK, `wxTicket` isolation, zero `window.setTimeout/Interval`, static-host relative `index.html` assets + local-vault auth fallback, and standalone single-file inline base64 SVG favicon + `__KT_STANDALONE_SINGLEFILE__` zero-404 `/api/*` short-circuit).
   - **Post-Build System Verifier (`scripts/verify-release-system.mjs`)** validates `dist/` hashed assets & v2 markers, `wechat-miniprogram/` & `wechat-minigame/` integrity, and standalone HTML offline closure (`< 2.2 MB`, inline `data:image/svg+xml` favicon & `__KT_STANDALONE_SINGLEFILE__` boot flag).

## Build, Test & Static Site Deployment Commands
```bash
npm install
npm run lint                 # oxlint --deny-warnings + 40-rule shift-left invariant linter
npm test -- --run            # Run full Vitest gameplay, platform SDK, progression, cosmetics & invariant suites
npm run build                # Runs lint -> tsc -b -> vite build -> post-build verify-release-system.mjs
npm run build:standalone     # Runs full build -> Preact single-file HTML -> standalone release verification
npm run verify:release       # Standalone post-build verification check on ./dist & WeChat shells
```

## Deploying Publicly via Codex / ChatGPT `@Sites`
When asked to deploy this project as a public standalone website via **Codex Sites (`@Sites`)**:
1. Run `npm run build` so `./dist` contains the verified, optimized static site (`index.html` + hashed JS/CSS assets; all Q-version Chibi sprites and WebAudio SFX are embedded/procedural with zero external asset dependencies).
2. Publish `./dist` (or `./release/kill-team-pixel-standalone.html`) using `@Sites` as a static SPA (`index.html` entry; optional lightweight Cloudflare Worker / Node server hosting `server/apiMiddleware.ts` for `/api/auth/*`, `/api/profile/*`, and `/api/rooms/:code` cross-device sync).
3. Ensure link sharing is set to **Public (`Anyone with the link`)** so external players can open and play immediately in mobile, desktop, or WeChat WebView browsers.
