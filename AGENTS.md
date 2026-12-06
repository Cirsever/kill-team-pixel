# AGENTS.md — Kill Team: Chibi Ops (`杀戮小队：战棋对弈`)

This repository contains the complete, self-contained web tactical board game **Kill Team: Chibi Ops (`杀戮小队：战棋对弈`)**, built with React 19 + TypeScript + Vite + HTML5 3x Retina Canvas (with an additional zero-dependency Preact single-file bundle in `release/kill-team-pixel-standalone.html`).

## Recommended Codex Model & Reasoning Configuration
- **Model**: `gpt-6.2-sol` (Codex Sol 6.2)
- **Reasoning Effort**: `high` (`-c model_reasoning_effort="high"`)

## Core Game Capabilities Synced in This Codebase
1. **Competitive Mini-Program Style Lobby & Modes (`src/components/SetupScreen.tsx`, `src/data/matchmaking.ts`)**:
   - Kyu/Dan ELO rating system (`9级` ~ `九段`), Ranked AI Matchmaking, Same-Screen 2P Hotseat, 4-Digit Room Invite PVP (`/api/rooms/*` optional middleware with graceful offline fallback), and **3 Chess-Style Tactical Endgame Puzzles (`实战残局闯关`)**.
   - **2-Step Pre-Battle Flow**:
     - Step 1 (Left/Right): Choose from 6 Warhammer 40K factions (7 rosters including dual Space Wolves packs) on the left; configure individual operatives (weapons, faction-exclusive relics like Space Wolves *Wolfteeth Necklace* & *Purity Seal*, initial `Conceal` / `Engage` stance) on the top-right and 4 EP shared/faction equipment below.
     - Step 2: Dual D6 Roll for Killzone Map & Crit Op Mission + manual Tac Op & Secret Primary Bet + **3-Stage Chess/Go Clock presets**.
2. **Authentic KT3E Per-Turn CP Supply & Multi-Ploy Stacking (`src/engine/gameLogic.ts`, `src/components/CardsAndCodexModal.tsx`, `src/components/CombatModals.tsx`)**:
   - Explicit CP supply every Turning Point: TP1 awards `+1 CP` to both sides; TP2–4 awards `+1 CP` to the Initiative side and `+2 CP` catch-up bonus to the Non-Initiative side.
   - **Simultaneous Multi-Ploy Activation**: Players can stack multiple distinct Strategy Ploys (with 1-click toggle & CP refund during Strategy Phase) and multiple Firefight Ploys (including inline 1-click activation directly inside `ShootingModal` and `MeleeModal`).
3. **2.5D Non-Occluding Miniature Pedestals & Active `1F / 2F` Two-Story Buildings (`src/components/BattlefieldCanvas.tsx`, `src/engine/geometry.ts`)**:
   - Translucent glass miniature bases (`0.14` center alpha) + elevated Q-version Chibi standees + bottom `脚下区域透视条` so terrain and objectives beneath pieces are never obscured.
   - Two-story buildings across all 3 Killzones (`1F` indoor cover with `0"` climb vs `▲2F` Vantage deck with `+1.5"` climb &俯射破轻掩体隐蔽), in-place `1AP` floor switching (`🪜`), automatic circular X-Ray cutaway lenses over `1F` units, and a 4-mode **Multi-Layer View & Debugger Bar (`🏢 2.5D立体 / 🏠 1F室内剖面 / ▲ 2F二层高台 / 🔧 多层调试`)**.
4. **3-Stage Competitive Chess/Go Clock (`src/App.tsx`)**:
   - Default `1m00s` (or `1m30s`) per-step clock + `3m00s` (or `5m00s`) reserve bank; once reserve time hits `00:00`, every subsequent move enters a mandatory **`10s` Blitz (`快棋读秒`)** countdown.

## Build, Test & Static Site Deployment Commands
```bash
npm install
npm test -- --run          # Run all 21 Vitest gameplay & ruleset tests
npm run lint               # ESLint check
npm run build              # Outputs static production web app to ./dist/
node scripts/bundle-single.mjs  # Outputs standalone single-file HTML to ./release/kill-team-pixel-standalone.html
```

## Deploying Publicly via Codex / ChatGPT `@Sites`
When asked to deploy this project as a public standalone website via **Codex Sites (`@Sites`)**:
1. Run `npm run build` so `./dist` contains the optimized static site (`index.html` + hashed JS/CSS assets; all Q-version Chibi sprites and WebAudio SFX are embedded/procedural with zero external asset dependencies).
2. Publish `./dist` (or `./release/kill-team-pixel-standalone.html`) using `@Sites` as a static SPA (`index.html` entry; optional lightweight Cloudflare Worker / D1 or KV handler if enabling `/api/rooms/:code` online room state sync across devices).
3. Ensure link sharing is set to **Public (`Anyone with the link`)** so external players can open and play immediately in mobile or desktop browsers.
