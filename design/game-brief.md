# Kill Team: Chibi Ops (`杀戮小队：战棋对弈`) — Design Brief

## Core Player Experience
- **Tabletop authenticity first**: Real Warhammer 40K Kill Team 3E / Armageddon rules (`Conceal` vs `Engage`, `Heavy/Dash`, `Obscured`, `Brutal` parry-restriction, Nobz `Might Makes Right` `1D6`/`+1D3` & 8 official ploys, `LotD` Manifestation Reserves, `Counteract`, `TP1 +1/+1 CP` -> `TP2+ +1/+2 CP` catch-up).
- **Zero-friction digital pacing**: Do NOT force tedious 6-click loops or layout jumps while preserving tactical choice (4-step manual dice vs 1-click Fast Dice, instant hover range/path preview, clean single reading spine on desktop).

## KEEP (Non-Negotiable Pins)
- Chibi standees with translucent non-occluding glass pedestals, Imperial Winged Skull crests + Purity Wax Seals, and multi-floor `2.5D / 1F / ▲ 2F / Debug` views.
- Dual D6 Roll-off Map/Crit-Op setup, 4 EP shared+faction equipment, Chess/Go 3-stage clock, Kyu/Dan ELO, and optional LLM Commander.
- All 48 existing Vitest gameplay/rules assertions preserved & green.

## AVOID
- **Phantom/fallback zone badges**: Never fall back non-mine zone tokens (`manifestation`, etc.) to `电磁诡雷`.
- **Stale banners**: Clear `aiBanner` once combat modals or AI turns hand control back to the player.
- **Layout-shifting drawers**: Opening `⚙️ 交互` MUST float above the command deck without resizing or jumping the battlefield canvas.
- **Disabled buttons without explanation**: Always tell the player *why* an action/parry button is disabled (e.g., `Brutal` blocks normal parries, out of range, Concealed).
- **Terminology drift**: Always call the active stance **`▲ 交战 (Engage)`** (never mix `▲ 进攻` vs `▲ 交战`).
- **Grid blowout on zoom**: Center column must use `minmax(0, 1fr)` / `min-width: 0` and wrapping toolbars so zooming to 120%+ never pushes zoom controls or Drop Zones out of bounds.

## After Play (2026-12-21 Playtester Audit Fixes)
1. Fix phantom `电磁诡雷` zone chips (`manifestation` beacons labeled properly).
2. Fix `aiBanner` clearing on modal close/cancel and player handover.
3. Promote `💨 冲刺 Dash` directly onto the main command deck; convert `⚙️ 交互` tray into a non-shifting floating popover; allow opening `⚙️ 交互` when operative has 0 AP unique actions (`别磨蹭了!`).
4. Fix `120%` zoom viewport centering & `.battle-main-grid` `minmax(0, 1fr)` width containment + larger center board share on `1440x900`.
5. Support clicking friendly/enemy operatives in the left squad panel while targeting (`buff_ally` / `heal_ally` / `shoot` / `fight` / `scan_enemy`).
6. Hide `▲ 2F(+1.5")` floor selector when `actionMode === 'dash'`; clarify `Brutal` parry-lock labels & Riled mutual-exclusion tooltips; filter ranged-only universal ploys (`压制火力校准`) out of `MeleeModal`; add inline ploy summary text in combat chips.
7. Restrict Nobz Boss gear (`老大战旗`/`焊铁重甲`/`咬人史古格`/`技霸特改`) away from Grots; differentiate `nobz_waaagh_bash` Boss Kultur from `WAAAGH!` Strategy Ploy; unify `▲ 交战` copy and fix `Killa Boss` passive & `Counteract` AI log wording.
