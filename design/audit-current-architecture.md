# Kill Team: Chibi Ops (`杀戮小队：战棋对弈`) — 当前架构与玩法 UX 深度审计报告

> **审计日期**：2026-12-25  
> **审计范围**：`/home/antigravity/Cirsever/kill-team-pixel`（只读全量代码审计，38,264 行源码，5 个 Vitest 测试文件 / 55 个用例）  
> **目标定位**：为将本项目升级为《象棋手游》/《皇室战争》风格的 **Web + 微信小程序双端可持续运营战棋游戏**，提供精确到文件路径与行号的现状基线、商业化外观挂点、大厅减负方案、双端平台抽离清单与左移（Shift-Left）规则静态校验规范。

---

## 一、当前阵营与编制基线（实际为 8 阵营 / 9 编制）

> **重要偏差提示**：仓库文档 `AGENTS.md` 仍停留在旧版“6 阵营 / 7 编制”描述；代码库实际已在 `src/types/game.ts:9-28` 与 `src/data/factions.ts:3964-4039` 扩展至 **8 个阵营（`FactionGroup`）共 9 个可玩编制（`RosterDefinition`）**（新增了《哈米吉多顿》扩展的 `咒缚军团` 与 `兽人老大队`）。

### 1.1 全量 9 编制盘点表

| 序号 | `RosterVariantId` | `FactionId` | 中文名 / 定位 | 源码位置 | 人数 / 团策数 / 子教条 | 核心机制与打法 | 上手复杂度 |
| :-: | :--- | :--- | :--- | :--- | :-: | :--- | :-: |
| 1 | `aod_intercession` | `angels_of_death` | **死亡天使 · 星际战士**（全能战术小队） | `src/data/factions.ts:918-1305` | 6人 / 4团策 / 有 | 阿斯塔特双射/双砍、铁光环连长、战团战术灵活切换，攻防均衡 | ★☆☆ 入门 |
| 2 | `sw_wolf_scouts` | `space_wolves` | **太空野狼 · 狼群侦察兵**（Dead Silence 官方） | `src/data/factions.ts:109-531` | 6人 / 4团策 / 有 | 召唤 6" 元素风暴提供远程遮蔽与隐蔽冲锋，携芬里斯巨狼突袭；**当前教学关与残局一主角** | ★★☆ 适中 |
| 3 | `ork_kommandos` | `kommandos` | **兽人特战兵 · 绿皮突击队**（精简 8/10 人） | `src/data/factions.ts:1695-2128` | 8人 / 4团策 / 有 | 隐蔽态直接冲锋、破墙小子无视实心墙穿行、炸弹史奎格自爆；**残局二主角** | ★★☆ 适中 |
| 4 | `sw_strike_pack` | `space_wolves` | **太空野狼 · 动力甲猎杀群**（基于 AoD 风味） | `src/data/factions.ts:532-917` | 6人 / 4团策 / 有 | 鲁斯之子冲锋狂怒加成 + 风暴盾重甲硬撼，与侦察兵同属太空野狼双编制 | ★☆☆ 入门 |
| 5 | `pm_bubonic` | `plague_marines` | **死亡守卫 · 瘟疫战帮**（慈父纳垢赐福） | `src/data/factions.ts:1306-1694` | 6人 / 4团策 / 有 | 5+ 恶心顽强免伤、施毒减伤、腐蝇毒雾铁桶守点，容错率高但机动慢 | ★★☆ 适中 |
| 6 | `admech_clade` | `hunter_clade` | **机械神教 · 猎杀支队**（精简 7/10 人） | `src/data/factions.ts:2129-2535` | 7人 / 4团策 / 有 | 每轮切换《万机教条指令》、全知测绘破掩体、跨音速双剑刺杀 | ★★★ 进阶 |
| 7 | `tau_pathfinders` | `pathfinders` | **钛帝国 · 探路者与潜行队**（精简 7/12 人） | `src/data/factions.ts:2536-2941` | 7人 / 4团策 / 有 | 标记光束（Markerlights）叠层增伤 + 磁轨步枪超远穿甲 + 无人机挡伤，极度依赖站位协同 | ★★★ 进阶 |
| 8 | `lotd_spectral` | `legion_of_the_damned` | **咒缚军团**（哈米吉多顿·亡火幽魂） | `src/data/factions.ts:2942-3406` | 8人(2场上+6预备) / 4团策 / 有 | 应需降临预备队（每轮最多具现 2 人）+ 亡火升腾（Pyromortis）+ 免疫受伤减速 | ★★★ 高阶 |
| 9 | `ork_nobz_mob` | `nobz_mob` | **兽人老大队**（哈米吉多顿·5老大+3屁精） | `src/data/factions.ts:3407-3962` | 8人(5老大+3屁精) / 8团策 / 有 | 强者为王（暴躁指示物 `1D6`/`+1D3` 互斥抉择）+ 弹药屁精 3" 双射 + 8 张官方团策 | ★★★ 高阶 |

### 1.2 推荐的「3 免费首发 + 6 金币解锁」阶梯体系

采用**零数值付费（Zero Pay-to-Win）**原则：所有队伍强度在 KT3E 规则内对等，金币解锁仅拓展战术流派与收藏体验。

- **默认免费首发 3 队（覆盖“精英全能 / 潜行风暴 / 人海趣味”三大原型，且 100% 匹配新手教学与残局）**：
  1. `aod_intercession`（死亡天使 · 星际战士）— 最直观的 6 人精英标杆，零额外资源条，新手 1 分钟看懂。
  2. `sw_wolf_scouts`（太空野狼 · 狼群侦察兵）— 教学关 & 残局一默认主角，具备招牌 6" 风暴视觉奇观。
  3. `ork_kommandos`（兽人特战兵）— 8 人潜行+穿墙+史奎格自爆，与帝国阵营形成鲜明视觉与打法反差，且为残局二主角。
- **金币解锁 6 队（若按经典 7 队基线计为前 4 队，另加 2 支《哈米吉多顿》扩展队作为赛季招牌解锁）**：
  - **第一梯队 · 入门扩展（建议 600–800 金币，约 3–5 局解锁）**：
    - `sw_strike_pack`（太空野狼 · 动力甲猎杀群，600 金币）
    - `pm_bubonic`（死亡守卫 · 瘟疫战帮，800 金币）
  - **第二梯队 · 进阶协同（建议 1000–1200 金币）**：
    - `admech_clade`（机械神教 · 猎杀支队，1000 金币）
    - `tau_pathfinders`（钛帝国 · 探路者与潜行队，1200 金币）
  - **第三梯队 · 哈米吉多顿传说（建议 1500–1800 金币，赛季主打长线目标）**：
    - `lotd_spectral`（咒缚军团，1500 金币）
    - `ork_nobz_mob`（兽人老大队，1800 金币）

---

## 二、精灵、底座、战斗特效与战区地图渲染管线（零平衡影响外观挂点）

### 2.1 现有渲染架构全景

| 渲染层 | 核心文件与行号 | 当前实现机制 |
| :--- | :--- | :--- |
| **高清静态立绘资产** | `src/assets/hdPixelSprites.ts:3-76` | 全量内嵌 `data:image/webp;base64,...`（`HD_FACTION_HERO_URLS` 与 `HD_OPERATIVE_SPRITE_URLS`），文件体积 **~992 KB**，零外链依赖。 |
| **立绘烘焙与缓存** | `src/renderer/pixelSprites.ts:12-207`, `303-822`, `824-930` | `getOperativeBoardSprite()`（`L147-207`）优先解码 WebP 高清立绘（失败则回退 `getOperativePixelCanvas()` 程序化像素绘制），通过 `measureOpaqueBounds()` 紧裁透明边，按 `getOperativeRenderMetrics()`（`L22-62` 按 25mm/28mm/32mm/40mm/60x35mm 分级）以 `RENDER_SCALE = 3` 预烘焙至离屏 Canvas 并缓存于 `boardSpriteCache`（键为 `${templateId}_${hd\|proc}_${frame}_s${renderScale}`）。 |
| **战区静态底图与地形缓存** | `src/components/BattlefieldCanvas.tsx:93-96`, `720-1212` | 逻辑尺寸 `528×720`（`22"×30"`, `PX_PER_INCH=24`），3x 超采至 `1584×2160`。`drawStaticGroundAndTerrains()`（`L720-1174`）绘制地面调色板（`kz.groundPalette`）、部署线/刻度尺、2.5D 地形与双层建筑（含 1F X-Ray 剖面洞 `cutawayPoints` `L948-968`），并由 `staticTerrainCacheRef`（`L1181-1202`）按 `staticCacheKey` 缓存复用，避免每帧重绘地形。 |
| **2.5D 透视底座与棋子立牌** | `src/components/BattlefieldCanvas.tsx:35-44`, `2198-2375` | 按 `floor` 与 `y` 排序后绘制：① 2F 金色浮空阴影环（`L2258-2266`）；② `0.14` 透明度玻璃底座填充（`L2269-2278`）；③ 敌我外框与选中光环（`L2281-2293`）；④ 中心十字圆点（`L2296-2299`）；⑤ 预烘焙 Q 版立牌（`L2302-2331`）与受击白闪（`L2333-2349`）；⑥ 底座下方紧凑血条与 `1F/▲2F` 徽章（`L2354-2375`）。 |
| **战斗特效与浮动文字** | `src/engine/gameLogic.ts:56-64` & `src/components/BattlefieldCanvas.tsx:2552-2619` | 逻辑层通过 `makeEffect()` 写入 `state.effects: FloatingEffect[]`（类型：`damage \| heal \| beam \| slash \| explosion \| callout`）；渲染层按 `wallNow - fx.createdAt`（1150ms 生命周期）绘制光束、爆圈、十字斩痕，并将文字推入 `deferredTopLabels` 在 Pass 10（`L2616-2619`）置顶矢量绘制。智能帧率调度在 `L2622-2659`（激活动画 60fps，闲置 10fps）。 |
| **投骰托盘与骰子皮肤** | `src/components/PixelDiceRoller.tsx:32-95` & `src/components/CombatModals.tsx:394, 434, 1047, 1066` | `PixelD6Cube` 与 `AnimatedDiceRow` 通过 CSS 类 `px-d6-wrap variant-*` 渲染 3×3 点阵像素 D6 与滚动/落地动画。 |

### 2.2 零平衡影响商业化外观挂点设计

所有外观配置仅存于玩家档案 / 渲染层 `CosmeticLoadout`（不进入 `geometry.ts` 碰撞/视线计算与 `combat.ts` 伤害结算），确保 **100% 竞技公平**：

1. **小队涂装 / 配色皮肤（Team Skins & Colorways）**
   - **最佳挂点**：`src/renderer/pixelSprites.ts:147-207`（`getOperativeBoardSprite`）与 `L824-836`（`getOperativeDataUrl`）。
   - **实现方式**：新增可选参数 `skin?: OperativeSkinSpec`（包含 `id`、`hueRotateDeg`、`tintColor`、`tintAlpha`、`outlineGlowColor` 或程序化配色替换 `primaryColor/trimColor`）。将 `skin.id` 拼入 `boardSpriteCache` 的 `key`（`L153`），在烘焙 `out` 离屏 Canvas 时一次性执行 `oCtx.filter` / 像素着色后处理（仅首次烘焙耗时 <2ms，对局内 0 额外开销）。
2. **底座样式（Pedestal Styles：帝国金纹 / 芬里斯冰霜 / 熔岩裂纹 / 机械齿轮）**
   - **最佳挂点**：`src/components/BattlefieldCanvas.tsx:2255-2300`。
   - **约束红线**：严格复用 `getBaseEllipsePx(op.template.baseSize)`（`L35-44`）返回的 `rx, ry`，**绝不改变底座尺寸**，且中心填充透明度不得高于 `0.22` 以守住“脚下地形与目标点透视可见”红线。
   - **实现方式**：在 `L2268-2299` 之间根据 `playerCosmetics.pedestalStyle` 渲染装饰性外环纹理（虚线齿轮、双层金边、冰晶角标、熔岩微光）。
3. **战斗命中 / 光环特效（Combat Hit & Aura VFX）**
   - **最佳挂点**：`src/components/BattlefieldCanvas.tsx:2552-2614`（`beam` / `explosion` / `slash` 粒子样式）及 `L2333-2349`（受击闪烁色调），以及 `src/components/PixelDiceRoller.tsx:53-67`（为 `px-d6-wrap` 附加 `dice-skin-${skinId}` 样式类，支持帝国黄金骰、纳垢骨骰、钛能蓝光骰等）。
4. **战区地图视觉主题（Killzone Map Themes：黄昏血战 / 极夜探照 / 沙暴老照片 / 经典羊皮纸）**
   - **最佳挂点**：`src/components/BattlefieldCanvas.tsx:728-774`（地面调色板覆写）、`L926, 939, 1058-1085`（建筑/掩体色表覆写）与 `L1181`（将 `mapThemeId` 加入 `staticCacheKey`）。由于底图整张走离屏缓存，切换主题零帧率损耗，且 `TerrainFeature` 几何坐标完全不变。

---

## 三、大厅、新手引导与成长体系基线及减负重构建议

### 3.1 现有入口与系统梳理

- **状态流转 (`src/components/SetupScreen.tsx:75, 106-108`)**：
  - `lobby`（大厅总览）→ `squad`（队伍与 4EP 军备）→（同屏双人额外经过 `pvp_handover` 与 `pvp_p2`）→ `mission`（双 D6 抽签地图/任务、机密卡、核心押注、棋钟档位）。
- **棋力段位与残局 (`src/data/matchmaking.ts`)**：
  - `CommanderProfile`（`L14-22`）：仅记录 `elo`（初始 1200）、`wins/losses/draws`、`winStreak/bestStreak`、`clearedPuzzles[]`，存盘键 `kt_commander_profile_v1`（`L32`）。**尚无玩家账号/昵称、金币、指挥官等级/经验、已解锁队伍列表、外观库存或每日任务进度**。
  - 7 档棋力段位（`L44-106`）：`9级` → `6级` → `3级` → `初段` → `三段` → `五段` → `九段`。
  - 3 关一回合残局（`ENDGAME_PUZZLES`, `L230-560`）：`puzzle_storm_ambush`（风雪破枪阵）、`puzzle_breacha_dynamite`（破墙爆破奇袭）、`puzzle_smoke_clutch`（浓烟绝杀夺旗）。
- **局内聚光灯引导 (`src/components/GuidedTutorialOverlay.tsx:1-828`)**：
  - 仅在 `state.tutorial?.active && state.screen === 'battle'` 时生效（`L128`），通过 `requestAnimationFrame` 持续测量 DOM / Canvas 区域并挖孔高亮（`L567-625`, `L720-768`），覆盖布阵 → 先攻 → 移动 → 隐蔽/交战切换 → 射击/近战 4 步投骰。

### 3.2 首次启动「过重 / 复杂」的具体 UX 摩擦点

1. **顶部导航栏信息过载（`SetupScreen.tsx:1010-1142`）**：首屏顶部一次性堆叠了 8~9 个按钮（`🏛️ 对弈大厅`、`🛠️ 编队军备`、`🎲 战区抽签开战`、`🎓 新手教学关`、`🧭 引导：开`、`🔊`、`🤖 AI 模型`、`📚 地图与战术馆`、`📖 规则速通`），在移动端/小程序竖屏下极易折行拥挤，主次不分。
2. **「立即匹配排位」并非真正一键开战（`SetupScreen.tsx:1391-1403`）**：大厅最醒目的金色主按钮写着 `⚡ 立即匹配排位（去 Roll 地图开战）▸`，点击后却跳转进近千行的 Step 2 配置页（`L2329-3245`：含 9 张地图/双 D6 投掷、6 主任务、10 机密卡、3 种核心押注、棋钟档位），对首局轻度玩家形成明显认知墙。
3. **大厅文案与实际内容脱节（`SetupScreen.tsx:1510, 1522`）**：局外研习室仍写死 `3 张杀戮区立体地图` / `🗺️ 浏览 3 张战区地图`，但 `src/data/missions.ts` 实际已有 **9 张战区地图**（沃库斯、绞架暗渊、芬里斯钻井平台 + 哈米吉多顿 6 图，`L5, 264, 580, 799, 1020, 1276, 1532, 1788, 2044`）。
4. **编队页全量平铺 9 队与 4EP 细粒度配装（`SetupScreen.tsx:1546-2264`）**：新手刚点进编队就要面对 9 个编制、单兵武器替换、单兵圣物、全队 4EP 通用装备、开局姿态切换，缺乏“推荐一键配装 / 进阶自定义折叠”分层。
5. **新手教学缺乏阶梯式「训练营」闭环（`GuidedTutorialOverlay.tsx:128, 325`）**：当前只有 1 个长链路完整实战教学关（且在 `L325` 硬编码了 `sw_wolf_scouts` 风暴判定），缺少《皇室战争》式「3 关渐进训练营（①移动与掩体 → ②投骰与近战拼刀 → ③任务夺点与残局解杀）」及完成即发金币的即时正反馈。

### 3.3 《象棋手游》/《皇室战争》风格大厅重构蓝图

建议将 `SetupScreen.tsx` 重构为 **4 Tab 清晰主导航 + 顶部资产条 + 渐进式披露（Progressive Disclosure）**：

- **顶部指挥官状态栏（固定单行）**：头像 + 微信/游客登录态 + 指挥官等级/XP 条 + **金币余额** + 段位徽章（`9级~九段`）+ 设置图标（收纳音效、引导开关、🤖 LLM 模型高级设置、📖 规则书）。
- **主视图 Tab 1 · 对弈大厅（Home Hub）**：
  - 中央：当前出战小队 Q 版陈列台（带当前穿戴皮肤/底座预览 + 一键切换已解锁小队）。
  - 核心主按钮（唯一金色巨型 CTA）：**`⚡ 快速开战 / 段位匹配`**（默认使用推荐预设直接进入战前 3 秒快速 Roll 盘或一键开打；将“自定义地图/机密卡/棋钟/KT3E 完整赛前流程”折叠在次级按钮 `⚙️ 高级赛前自定义` 后）。
  - 次级入口并排卡片：**`🤝 好友对弈`**（同屏盲选 / 4 位房号）与 **`🧩 残局闯关`**（显示已破局数与首通金币奖励）。
- **主视图 Tab 2 · 新手训练营（3-Stage Bootcamp）**：
  - 将现有教学引导与 3 关残局串联为 3 阶段新手任务链（每关 1~2 分钟，首次通关发放金币，3 关全通赠送首支金币队解锁资金）。
- **主视图 Tab 3 · 军械库与商店（Armory & Shop）**：
  - 子标签 A：**小队招募**（3 免费首发 + 6 金币解锁，支持免费试用预览与数据卡查看）。
  - 子标签 B：**外观工坊**（小队涂装、底座样式、骰子皮肤、战斗特效、地图主题 — 全部金币兑换、零数值加成）。
  - 子标签 C：**高级 KT3E 配装台**（将原 `SetupScreen.tsx` Step 1 的 4EP 细粒度武器/圣物/开局姿态配置收纳入此，老手可随时精调）。
- **主视图 Tab 4 · 战区档案（Codex & Library）**：整合现有的地图预览（动态显示 `KILLZONES.length` = 9 张）、任务卡与 9 队团策库。

---

## 四、平台 API 与后端接口全量盘点（双端 `src/platform/` 抽离基线）

为同时支持 **Web 浏览器** 与 **微信小程序**（小游戏/原生 Canvas 或 WebView 混合），必须消除 `src/` 中所有直接调用浏览器全局对象的代码，统一收敛至 `src/platform/`。

### 4.1 现有浏览器直接调用全量清单

| 类别 | 文件与行号 | 当前调用内容 | 微信小程序对应替代方案 |
| :--- | :--- | :--- | :--- |
| **`localStorage` 持久化** | `src/data/matchmaking.ts:110, 131` | 读写 `kt_commander_profile_v1` | `wx.getStorageSync` / `wx.setStorageSync`（并同步云端存档） |
| | `src/engine/llmAi.ts:26, 46` | 读写 `kt_llm_ai_config_v1` | 经 `platform.storage` 抽象层读写 |
| | `src/App.tsx:537, 2333, 2335, 4982, 5001` | 读写/删除 `kt_tutorial_dismissed` | 经 `platform.storage` 抽象层读写 |
| | `src/components/SetupScreen.tsx:881, 910` | 读写/删除 `kt_tutorial_dismissed` | 经 `platform.storage` 抽象层读写 |
| **`fetch()` 网络请求** | `src/components/SetupScreen.tsx:711, 765, 800, 832, 854` | `/api/rooms/create`, `/api/rooms/:code`, `/api/rooms/:code/join`, `/api/rooms/:code/state` | 经 `platform.http` 封装（Web 用 `fetch`，微信用 `wx.request` + 合法 HTTPS 域名） |
| | `src/App.tsx:379, 401` | `POST /api/rooms/:code/state`, `GET /api/rooms/:code` 轮询同步 | 同上（后续可升级为 WebSocket / `wx.connectSocket`） |
| | `src/engine/llmAi.ts:195, 224` | 外部 LLM OpenAI 兼容端点直连 | 经 `platform.http` 封装（小程序端需走后端代理满足域名白名单） |
| **WebAudio 音效** | `src/engine/sfx.ts:3-23` | `window.AudioContext \|\| window.webkitAudioContext` 振荡器合成 | Web 保留 WebAudio；微信使用 `wx.createWebAudioContext()`（基础库 2.16+ 原生支持相同振荡器 API！） |
| **视口与定时 / DOM** | `src/App.tsx:4043` | `window.innerWidth >= 1060` | 经 `platform.viewport.getSize()`（微信 `wx.getWindowInfo()`） |
| | `src/components/GuidedTutorialOverlay.tsx:102-103, 575-576, 581-606` | `window.innerWidth/innerHeight`, `document.getElementById/querySelector` | 经 `platform.viewport` 封装；小程序端聚光灯测量需按环境分支 |
| | `src/components/BattlefieldCanvas.tsx:1185, 2643, 2655, 2669` | `document.createElement('canvas')`, `window.setTimeout/clearTimeout` | 离屏画布经 `platform.canvas.createOffscreen()`（微信 `wx.createOffscreenCanvas`）；定时器改用 `globalThis.setTimeout` |
| | `src/components/SetupScreen.tsx:393, 411, 425, 436` | `window.setTimeout` | 改用 `globalThis.setTimeout` |

### 4.2 现有后端中间件盘点 (`vite.config.ts:5-115`)

当前 `ktPvpRoomPlugin()` 在 Vite dev/preview 服务器内存中维护 `Map<string, RoomEntry>`，暴露 4 个 REST 端点：
- `POST /api/rooms/create`（`L49-64`）：分配 4 位数字房号，写入 `hostMeta`。
- `GET /api/rooms/:code`（`L76-79`）：轮询房间状态与最新 `gameState`。
- `POST /api/rooms/:code/join`（`L81-88`）：写入 `guestMeta`，切换状态为 `playing`。
- `POST /api/rooms/:code/state`（`L90-99`）：覆盖写入整份 `gameState`。

> **架构缺口**：该中间件仅在本地开发/预览态有效，无持久化、无鉴权、无用户档案/金币/商店接口。抽离 `src/platform/` 时建议同步定义统一后端 API 契约（`/api/auth/*`, `/api/profile`, `/api/shop/unlock`, `/api/match/settle`, `/api/rooms/*`），并提供**本地离线 Mock 适配器（Graceful Offline Fallback）**，确保静态托管与单文件版依然 100% 离线可玩。

### 4.3 微信小程序包体预警

- `src/assets/hdPixelSprites.ts` 当前以 base64 内嵌所有立绘，体积达 **991.8 KB**；单文件 HTML 产物（`scripts/bundle-single.mjs`）会将其全部打入主包。
- 微信小程序主包上限为 **2 MB**（分包后总包 20 MB）。双端改造时需规划将高清精灵表与音频/地图资产支持按需分包或 CDN 加载（Web 单文件版仍保留内联）。

---

## 五、测试、构建与左移（Shift-Left）静态校验基线

### 5.1 Vitest 测试套件基线（5 文件 / 55 用例，全部通过，耗时 1.48s）

| 测试文件 | 用例数 | 覆盖核心领域 |
| :--- | :-: | :--- |
| `src/__tests__/mvp.test.ts` | 22 | 完整 4 转折点模拟、隐蔽/掩体/制高点/烟雾、射界与近战拼刀、Gallowdark 舱门与破墙、4EP 装备、3 关残局、CP 补给与多团策叠加、双层建筑 1F/2F、双人热座盲选 |
| `src/__tests__/kt3e_alignment.test.ts` | 11 | 受伤 -2" 减速、Dash 禁爬 2F、制高点破轻掩体隐蔽 1 暴/2 普自动掩体、重掩体遮蔽、Shock/Stun 跨回合持续、Counteract 不误消耗、Sssshhh 撤回、Skav Squig 减 APL、底盘大小分级 |
| `src/__tests__/armageddon_engine.test.ts` | 10 | 哈米吉多顿 6 图无重叠校验、Nobz 8 团策与 Riled `1D6`/`+1D3` 互斥、咒缚军团预备队具现上限、严格隐蔽保护（含 LLM JSON 过滤）、Grot 禁用 Boss 装备、`manifestation` 标记映射、`aiBanner` 清理 |
| `src/__tests__/boardViewport.test.ts` | 6 | 棋盘缩放锚点、双指捏合、平移边界夹紧与重置 |
| `src/__tests__/tactics_and_library.test.ts` | 6 | 全部 9 队子教条/战术指南、全部 9 图指南与 6 步赛前仪式、通用团策切换退款、`ploy_machine_heal` 治疗验证 |

### 5.2 构建与 Lint 基线

- **`npm run build`**：`tsc -b && vite build`（`package.json:8`）。
- **`npm run build:standalone`**：先构建再运行 `scripts/bundle-single.mjs`（`L1-71`），利用 `preact/compat` 别名打包零依赖 IIFE 单文件至 `release/kill-team-pixel-standalone.html`。
- **`npm run lint`**：`oxlint`（`.oxlintrc.json:1-9`，启用 `react`、`typescript`、`oxc` 插件，116 条规则）。当前 **0 errors，3 warnings**，均为 `react(set-state-in-effect)`：
  1. `src/components/GuidedTutorialOverlay.tsx:569`（`!cue` 时同步 `setSpotRect(null)`）
  2. `src/App.tsx:360`（GameOver effect 内同步 `setEloDeltaSummary`）
  3. `src/App.tsx:516`（Watchdog effect 内同步 `setGameState`）

### 5.3 左移游戏不变量校验器（`scripts/lint-game-invariants.mjs`）规则设计

结合 `design/game-brief.md:12-27` 历史回归清单与本次审计新发现的隐患，建议新建 `scripts/lint-game-invariants.mjs` 并接入 `npm run lint`（`oxlint && node scripts/lint-game-invariants.mjs`）及 `npm run build` 前置检查，固化以下 **10 条自动化不变量**：

| 规则 ID | 检查目标 | 防回归来源 |
| :--- | :--- | :--- |
| `INV-01` **术语统一** | 扫描 `src/` 中 UI 文案，禁止出现 `▲ 进攻` / `进攻态` 与 **`▲ 交战`** 混用 | `design/game-brief.md:17, 27` |
| `INV-02` **禁止幽灵区域回退** | 检查 `getZoneTokenRuleInfo` 及 `BattlefieldCanvas.tsx` 区域渲染，禁止将非 `haywire_mine` 的 `BattlefieldZoneToken.type` 兜底映射为 `电磁诡雷` | `design/game-brief.md:13, 21` |
| `INV-03` **精灵 100% 覆盖** | 校验 `src/types/game.ts` 中所有 `SpriteArchetype` 均在 `HD_OPERATIVE_SPRITE_URLS`（`hdPixelSprites.ts`）存在有效条目 | 防止新加特工缺失立绘 |
| `INV-04` **地图/编制动态计数** | 禁止在 `SetupScreen.tsx` / `TacticalLibraryModal.tsx` 硬编码过期的 `3 张战区地图`、`6 阵营`、`7 队` 等静态数字（应读取 `KILLZONES.length` / `FACTION_GROUPS.length` / `ALL_ROSTERS.length`） | 本次审计发现（`SetupScreen.tsx:1510, 1522`） |
| `INV-05` **布局防爆框** | 校验 `src/App.css` 中 `.battle-main-grid` 中央列包含 `minmax(0, 1fr)` / `min-width: 0`，且交互抽屉使用浮动定位（不引起画布重排） | `design/game-brief.md:15, 18, 24` |
| `INV-06` **远程团策禁入近战弹窗** | 校验 `CombatModals.tsx` 的 `MeleeModal` 过滤掉 `ploy_univ_suppress_fire` 等纯远程通用团策 | `design/game-brief.md:26` |
| `INV-07` **Dash 禁显 2F 楼层切换** | 校验 `BattlefieldCanvas.tsx` / `App.tsx` 在 `actionMode === 'dash'` 时隐藏 `▲ 2F` 楼层选择器 | `design/game-brief.md:26` |
| `INV-08` **Nobz Boss 装备排除屁精** | 校验 `loadouts.ts` 中 Boss 专属装备（`老大战旗`/`焊铁重甲`/`咬人史古格`/`技霸特改`）包含非 Grot 过滤校验 | `design/game-brief.md:27` |
| `INV-09` **平台层隔离边界** | （`src/platform/` 落地后启用）禁止 `src/platform/` 之外的业务文件直接调用 `localStorage`、`fetch('/api/...)`、`new AudioContext` | 保障 Web + 微信小程序双端可移植性 |
| `INV-10` **商业化零数值污染** | （商店/外观系统落地后启用）禁止 `src/engine/combat.ts` 与 `src/engine/geometry.ts` 导入 `cosmetics` / `shop` / `skin` 模块 | 守住竞技公平（Zero Pay-to-Win）底线 |
