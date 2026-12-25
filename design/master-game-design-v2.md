# 《杀戮小队：战棋对弈》（Kill Team: Chibi Ops）v2 主游戏设计文档与 SWAP 双端工程技术规范

> **文档版本**：v2.0（Master Game Design & SWAP Engineering Specification）  
> **目标代码库**：`/home/antigravity/Cirsever/kill-team-pixel`  
> **技术基线**：React 19.3 + TypeScript 7.0 + Vite 8.4 + 3× Retina HTML5 Canvas + Preact 11 单文件离线包（`release/kill-team-pixel-standalone.html`）+ 微信小程序（`wechat-miniprogram/`）/ 微信小游戏桥接（`wechat-minigame/`）  
> **核心铁律**：**100% KT3E / 哈米吉多顿桌游规则保真** × **《象棋手游》/《皇室战争》级 3 秒零门槛开局** × **100% 零数值平衡影响（Zero Pay-to-Win）长线收集与外观商业化** × **0 外部二进制资产膨胀** × **0 Lint Warnings / 0 Errors 左移自动化门禁**。

---

## 第一章：产品定位与《象棋手游》/《皇室战争》流线型 UX 架构

### 1.1 核心体验演进：从“桌游配置表单”到“双端竞技战棋大厅”

通过对现行 38,264 行源码的深度审计（见 `design/audit-current-architecture.md`），当前游戏在局内拥有极高水准的 KT3E 规则深度与 2.5D 微缩棋盘表现，但首屏 `SetupScreen.tsx` 存在典型“桌游模拟器认知墙”（顶栏平铺 9 个功能按钮、“立即匹配”实际跳入近千行双步配装表单、9 支编制与 4 EP 军备无分层平铺、局外静态写死“3 张战区地图”而实际已有 9 张地图）。

v2 版本采用 **《腾讯天天象棋》的段位/残局清爽棋牌感** 与 **《皇室战争（Clash Royale）》的单屏陈列 + 一键开战 + 每日战备箱正反馈循环**，通过 **渐进式披露（Progressive Disclosure）** 同时满足两类核心人群：
- **新玩家 / 微信轻度战棋玩家**：进入大厅即可看到当前 Q 版小队陈列台与醒目金色主按钮 **`⚡ 快速开战`**，点击后自动套用官方平衡军表与智能战术预设，**3 秒内直入战场布阵**；通过 **3 关交互式新兵训练营** 在 6 分钟内掌握移动潜行、二层高台破隐投骰与冲锋夺点，首通即攒够解锁第一支新杀戮小队的军功金币。
- **战锤 40K KT3E 桌游老兵**：随时展开 **`🔧 进阶配装与战术整备`**（或进入军械库默认军表台），100% 保留单兵武器替换、单兵圣物（狼牙项链、纯洁印记、老大战旗等）、4 EP 通用/阵营装备、开局 `▼ 隐蔽` / `▲ 交战` 姿态、子教条、双 D6 战区/主任务抽签、机密战术卡（Tac Ops）、秘密核心押注（Primary Op）、三段式棋钟与 LLM 战术大脑。

---

### 1.2 顶栏常驻指挥官资产条（`TopAccountBar`）与微信胶囊安全区契约

大厅全页面顶部固定单行 **`TopAccountBar`**（桌面端高度 `52px`，移动端自适应双紧凑簇），取代原先拥挤折行的 9 按钮顶栏：

```text
+---------------------------------------------------------------------------------------------------+
| [头像] 芬里斯灰猎 (微信已同步 ▾) | Lv.12 [██████░░ 340/550] | 🪙 1,280 [+] | 🐺 初段 1268 | 🔊 📖 ⚙️ | (微信胶囊安全留白) |
+---------------------------------------------------------------------------------------------------+
```

1. **左簇（身份与等级）**：
   - **头像徽章 + 昵称 + 登录态角标**：显示 `游客` / `账号已同步` / `微信已登录`，点击弹出 `AccountAuthModal`（登录、改名、选头像、云端同步、离线引继码导入导出）。
   - **指挥官等级胶囊**：`Lv.1 ~ Lv.30` + 细长经验进度条（悬停/点击查看下一级军功金币里程碑）。
2. **中簇（核心货币与棋力段位）**：
   - **军功金币 `🪙 Gold`**：实时显示余额，点击 `+` 或胶囊直接切至 `🛡️ 军械库与涂装商店`。
   - **棋力段位徽章**：保留并强化现有围棋/象棋 7 档段位（`9级` → `6级` → `3级` → `初段` → `三段` → `五段` → `九段`）与当前 ELO 分值。
3. **右簇（高频轻量工具 + 胶囊避让）**：
   - 仅保留 3 个高辨识度图标按钮：`🔊/🔇`（静音切换）、`📖`（打开 `TacticalLibraryModal` 战区战术馆与 KT3E 规则速查，动态读取 `KILLZONES.length === 9` 与 `ALL_ROSTERS.length === 9`）、`⚙️`（弹出设置浮层：局内智能教练开关 `coachMode`、新手引导重置、🤖 `LlmAiConfigModal` 入口）。
   - **微信右上角胶囊硬性避让契约**：顶栏右侧内边距强制绑定 CSS 变量 `padding-right: max(12px, var(--kt-capsule-pad-right, 0px))`，顶部绑定 `padding-top: max(8px, var(--kt-safe-top, 0px))`；战中 `.battle-topbar .topbar-row-1` 与 `.topbar-right-btns` 同样应用该变量，确保在微信小程序 `navigationStyle: "custom"` 全屏模式下，右上角 `87px × 32px` 原生胶囊绝不遮挡棋钟或设置按钮。

---

### 1.3 四大主导航 Tab 架构（`SetupScreen` 4-Tab Home Hub）

大厅主体拆分为 **4 个职责单一、零信息重叠的一级 Tab**（桌面端置于顶栏下方水平分段导航，移动端/窄屏固定于底部安全区上方 `padding-bottom: max(8px, var(--kt-safe-bottom, 0px))`）：

| Tab 序号与名称 | 核心模块组成 | 关键交互与设计约束 |
| :--- | :--- | :--- |
| **Tab 1：`⚔️ 对战大厅`**<br>*(默认首屏)* | 1. **出战小队 2.5D 陈列舞台**：展示当前出战编制的 3~4 名代表特工立绘（实时渲染已穿戴的**小队涂装**与**玻璃底座皮肤**）+ 一键切换已解锁小队选择器 + 模式切换（`🏆 段位排位` / `🎯 休闲演练` + `新兵 AI` / `老兵 AI`）。<br>2. **每日三胜战备箱条（`每日三胜战备箱`）**：紧凑展示今日 `1胜` / `2胜` / `3胜` 宝箱节点与奖励进度。<br>3. **唯一金色主 CTA `⚡ 快速开战`**：1-Click 智能开局。<br>4. **折叠抽屉入口 `🔧 进阶配装与战术整备`**：展开完整 KT3E Step 1（军备/姿态/圣物）与 Step 2（双 D6 抽签/9 图/机密卡/核心押注/棋钟）。<br>5. **底部双副卡**：`🤝 好友对弈`（同屏双人盲选热座 / 4 位房号联机 + 微信一键邀战）与 `🧩 残局速进`（显示 `已破 X/3`）。 | 首屏零表单轰炸；未解锁小队不可作为玩家出战小队提交（若URL或旧存档指向未解锁队，自动回退至 `sw_wolf_scouts`），但可在陈列切换器中带 `🔒 去军械库预览/解锁` 标签跳转 Tab 3。 |
| **Tab 2：`🎓 新兵训练营 & 残局`** | 1. **新兵训练营（3 阶渐进实战关卡）**：Stage 1 *移动、冲刺与掩体潜行* → Stage 2 *交战开火、二层高台破隐与四步投骰* → Stage 3 *冲锋拼刀、格挡与主任务夺点*。显示首通状态、奖励（合计 `600 🪙 + 300 XP + 神圣双头鹰金环底座`）及 `重温关卡` 按钮。<br>2. **顶栏开关 `跳过引导 (老兵直通)`**：一键开启/关闭局内聚光灯引导（同步 `kt_tutorial_dismissed`），跳过引导绝不剥夺后续手动打训练营领首通奖励的权利。<br>3. **实战残局闯关（3 大象棋式一回合杀局）**：`风雪破枪阵`、`破墙爆破奇袭`、`浓烟绝杀夺旗`，整合首通金币/XP/ELO 奖励标识。 | 训练营与残局采用固定剧本阵容，不受玩家是否解锁对应队伍限制，保障首日玩法丰富度。 |
| **Tab 3：`🛡️ 军械库与涂装商店`** | 1. **子页签 A `🎖️ 小队招募`**：展示全部 9 支官方编制（3 免费首发 + 6 金币阶梯解锁 `600~1500 🪙`）。每张卡片均提供 **`📋 查看完整数据卡与团策`**（调用 `OperativeDetailModal` 与阵营团策预览，真正实现“先看图鉴再解锁”）。<br>2. **子页签 B `🎨 涂装与风格工坊`**：四大零数值外观分类（小队涂装、微缩底座、战斗特效&骰子皮肤、战区地图主题）+ 实时 Canvas/立绘预览台，支持一键金币解锁与穿戴。<br>3. **子页签 C `🔧 默认军表预设台`**：为任意已解锁小队保存默认单兵武器、4 EP 装备与子教条，`⚡ 快速开战` 自动读取玩家保存的预设。 | **严禁任何数值售卖**；余额不足时按钮显示明确差额提示（如 `还差 120 🪙 · 打赢 1 场排位或通关训练营即可获取`），绝不静默灰置。 |
| **Tab 4：`🏅 指挥官生涯 & 账号`** | 1. **指挥官档案与多端同步卡**：头像更换（8 款战锤 Q 版肖像）、昵称编辑、Web 账号密码登录 / 微信登录状态、`☁️ 立即云端同步`、`📋 导出/导入离线引继码`。<br>2. **指挥官等级里程碑（`Lv.1 ~ Lv.30`）**：可视化展示每级解锁头衔与升级军功金币奖励。<br>3. **战绩大盘与战术馆直通**：胜率/连胜/段位晋升进度、收集度（小队 `X/9`、涂装 `Y/32`）及 `📚 浏览全部 9 张杀戮区与团策百科` 入口。 | 动态展示 `KILLZONES.length`、`FACTION_GROUPS.length`、`ALL_ROSTERS.length`，彻底杜绝静态过期文案。 |

---

### 1.4 一键快速开战（`⚡ 快速开战`）智能预设算法

点击 `⚡ 快速开战` 时，不强制跳转 Step 1 / Step 2，而是由纯函数 `buildQuickPlayBattleState(profile, opts)` 按以下规则直接组装合法 `GameState` 并进入战场 `deployment` 阶段：
1. **我方编制与配装**：取当前选中的已解锁 `RosterVariantId`；若玩家在 `profile.savedLoadouts[rosterId]` 中保存过自定义 4 EP 配装，则优先应用玩家预设；否则自动应用官方平衡 4 EP 推荐预设 `getQuickPlayPresetForRoster(rosterId)`（例如精英远程/均衡队默认配 `烟雾弹 + 攀爬绳 + 掩体护栏 + 医疗兴奋剂` 共 4 EP，近战突击队配 `破片手雷包 + 烟雾弹 + 攀爬绳 + 纯洁护符`，侦察/潜行特工默认开局 `conceal`，重火力/前锋按推荐模板设姿态，自动选择首个推荐子教条 `subOptions[0]`）。
2. **AI 对手多样化抽取**：从全部 **9 支官方编制**（含玩家尚未解锁的 6 支编制，且优先避开与玩家完全相同的编制以增加对局新鲜感）中按随机种子抽取敌方编制，并自动为敌方装配对应 4 EP 竞技装备。
3. **地图、主任务、机密卡与押注**：自动执行一次公平双 D6 检定抽取 `KillzoneMap`（覆盖经典与哈米吉多顿 9 图池）与 `CritOpCard`，按我方编制的首选 `archetypes[0]` 自动匹配推荐 `TacOpCard`，默认核心押注设为最直观的 `'crit'`（主任务控制 +50% 加成），棋钟采用标准竞技档 `standard_60_180`（单步 `60s` + 保留 `180s` + `10s` 快棋读秒），并将玩家当前穿戴的 `EquippedCosmetics` 注入 `state.cosmetics`。

---

### 1.5 KT3E 桌游规则 100% 保真与战中 4-Bucket HUD 视觉预算

- **100% 规则保真红线（严禁任何简化或篡改）**：
  - 完整保留 `▼ 隐蔽 (Conceal)` 与 **`▲ 交战 (Engage)`**（全局统一术语，严禁混用 `▲ 进攻`）、轻重掩体与 `Obscured` 遮蔽减暴击降命中、`▲ 2F` 制高点（Vantage）俯射破轻掩体隐蔽且防御方自动保留 1 暴击或 2 普通掩体骰、`Heavy (Dash only)` 武器移动限制、`Injured` 受伤移动 `-2"` 与命中恶化、`Brutal` 凶残武器仅允许暴击格挡。
  - 完整保留《哈米吉多顿》扩展机制：兽人老大队（`ork_nobz_mob`）8 张官方团策、强者为王（暴躁指示物 `Riled` 近战无视首颗伤害 `1D6` 与劈砍增伤 `+1D3` 互斥抉择）、屁精禁止穿戴老大专属装备；咒缚军团（`lotd_spectral`）预备队具现（每转折点上限 2 人）与 `manifestation` 信标正确渲染（严禁回退为 `电磁诡雷`）；`Counteract` 1AP 2" 反击窗口；每转折点 CP 补给（`TP1` 双方 `+1 CP`；`TP2~4` 先手 `+1 CP` / 后手追赶 `+2 CP`）与多团策自由叠加。
- **战中 HUD 视觉预算（对齐 `Claude-Code-Game-Studios` 4-Bucket IA）**：
  - `1440×900` 桌面视口下，中央战场画布视口占比必须 **`>= 45%`**，`.battle-main-grid` 保持 `minmax(0, 1fr)` 防 `120%` 缩放爆框。
  - `💨 冲刺 (Dash)` 常驻主指令台，且 `actionMode === 'dash'` 时自动隐藏 `▲ 2F(+1.5")` 楼层切换器；`⚙️ 交互` 面板保持绝对/固定浮动气泡定位（`position: absolute/fixed`），展开时绝不挤压或跳动棋盘画布；`MeleeModal` 严格过滤 `ploy_univ_suppress_fire` 等纯远程通用团策，所有团策芯片内联显示效果摘要。

---

## 第二章：核心元系统设计（双端登录、新兵训练营、Lv.1~30 成长与金币经济）

### 2.1 统一账号档案模型（`CommanderAccountProfile` `schemaVersion: 2`）

在 `src/data/commanderProgression.ts` 中定义与平台无关的完整账号模型，持久化存储键为 `kt_commander_account_v2`（若未找到 `v2` 但检测到旧版 `kt_commander_profile_v1`，自动无损迁移 `elo/wins/losses/draws/winStreak/bestStreak/clearedPuzzles` 并发放 `200 🪙` 初始迎新军功金币）：

```ts
import type {
  EquipmentId,
  FactionId,
  OrderState,
  RosterVariantId,
  SquadCustomConfig,
} from '../types/game';

export type AccountAuthMode = 'guest' | 'web_account' | 'wechat';

export interface EquippedCosmeticsState {
  /** 按阵营装备的小队涂装 ID，缺省为 'skin_default' */
  teamSkinsByFaction: Partial<Record<FactionId, string>>;
  /** 我方微缩底座样式 ID，缺省为 'pedestal_tactical_glass' */
  pedestalId: string;
  /** 我方战斗命中粒子与骰子皮肤 ID，缺省为 'vfx_standard' */
  vfxId: string;
  /** 杀戮区地图视觉主题 ID，缺省为 'map_theme_classic' */
  mapThemeId: string;
}

export interface CommanderCareerStats {
  elo: number;
  wins: number;
  losses: number;
  draws: number;
  winStreak: number;
  bestStreak: number;
  totalMatches: number;
  totalVpScored: number;
}

export interface CommanderAccountProfile {
  schemaVersion: 2;
  uid: string;                        // 'guest_xxxx' | 'acc_xxxx' | 'wx_xxxx'
  authMode: AccountAuthMode;
  accountHandle?: string;             // Web 账号登录名（仅 web_account）
  nickname: string;                   // 默认 '新晋战团指挥官'
  avatarId: string;                   // 默认 'avatar_sw_scout'
  level: number;                      // 1 .. 30
  xp: number;                         // 当前等级内已获经验值
  gold: number;                       // 军功金币 🪙（初始迎新 200）
  unlockedRosterIds: RosterVariantId[]; // 默认含 3 支免费首发编制
  ownedCosmeticIds: string[];         // 默认含 4 类默认外观 ID
  equippedCosmetics: EquippedCosmeticsState;
  bootcampCompletedStages: string[];  // ['bootcamp_1_stealth_move', ...]
  tutorialSkippedByVeteran: boolean;  // '跳过引导 (老兵直通)' 状态
  clearedPuzzles: string[];           // 兼容原 3 关残局 ID
  dailyLastResetDate: string;         // 本地日历 'YYYY-MM-DD'
  dailyWinCount: number;              // 今日累计胜场 (0..99)
  dailyChestClaimedTiers: Array<1 | 2 | 3>; // 今日已领取战备箱档位
  dailyReplayRewardCount: number;     // 今日训练/残局重刷计次（上限 3 次防刷）
  savedLoadouts: Partial<Record<RosterVariantId, SquadCustomConfig>>;
  stats: CommanderCareerStats;
  updatedAt: number;                  // Unix ms 时间戳，用于云端冲突合并（Last-Write / Max-Progress Merge）
}
```

**档案合并策略（`mergeAccountProfiles(local, remote)`）**：当游客绑定 Web 账号或微信登录拉取云端档案时，采用**进度取并集（Monotonic Union Merge）**而非粗暴覆盖：`unlockedRosterIds`、`ownedCosmeticIds`、`bootcampCompletedStages`、`clearedPuzzles` 取去重并集；`level/xp` 与 `gold` 取更新时间最新或总资产更高的一方，确保玩家本地试玩打通的训练营与解锁永远不会因登录而丢失！

---

### 2.2 双端登录与多端同步体验（`AccountAuthModal`）

1. **零阻碍自动游客入场（Guest Auto-Login）**：首次打开 Web、离线单页版或微信小程序时，无需任何强制注册弹窗，自动初始化 `authMode: 'guest'` 本地档案，玩家可立即点击 `⚡ 快速开战`。
2. **Web 账号一键登录 / 注册（`/api/auth/login`）**：输入 `账号名 + 通行口令（Passcode）`，若账号不存在自动创建并合并当前游客进度；若已存在则验证口令并拉取合并云端档案。
3. **微信小程序静默/一键登录（`wx.login` -> `/api/auth/wx-login` & `wxTicket`）**：
   - 在 `wechat-miniprogram/` 原生壳启动时自动调用 `wx.login()` 换取 60 秒一次性 `wxTicket` 注入 `<web-view>` URL；H5 启动后通过 `platform.auth.bootstrapSession()` 静默兑换会话 Token 并切换为 `authMode: 'wechat'`。
   - 若处于无后端纯静态环境，自动优雅降级为微信本地存储档案，不报错、不阻塞开局。
4. **纯离线跨端引继码（`Offline Profile Sync Code`）**：针对 `release/kill-team-pixel-standalone.html` 与纯静态 `@Sites` 部署场景，提供 `KT2-<Base64UrlPayload>.<FNV1aChecksum>` 格式的离线引继码一键复制与导入校验（防手误篡改校验和），即使在 `0` 后端条件下也能在手机与电脑浏览器间无缝迁移档案。

---

### 2.3 三阶段交互式新兵训练营（`新兵训练营` `src/data/bootcamp.ts`）

将单线程冗长引导重构为 **3 个每关 90 秒、目标聚焦、随玩随领奖的独立微缩实战教学关**（在 `src/data/bootcamp.ts` 中通过 `BOOTCAMP_STAGES` 构建确定性 `GameState`，并由 `GuidedTutorialOverlay.tsx` 根据 `state.bootcampStageId` 提供精准步骤聚光灯）：

| 关卡 ID | 关卡标题与核心教学点 | 剧本配置（固定免费编制，零解锁门槛） | 通关判定条件 | 首通奖励 |
| :--- | :--- | :--- | :--- | :--- |
| `bootcamp_1_stealth_move` | **第一课：移动、冲刺与掩体潜行**<br>*(Move, Dash & Conceal Cover)* | 地图：`volkus` 局部安全走廊；我方：`sw_wolf_scouts` 狼群侦察尖兵（初始 `▼ 隐蔽`）；敌方：1 名远端哨兵把守火线。 | 1. 选中特工完成自由英寸 `移动 (Move)` 贴靠重/轻掩体；<br>2. 使用 `💨 冲刺 (Dash)` 推进至目标中继点 A 控制区，且保持 `▼ 隐蔽` 免疫敌方平地射击。 | **`+150 🪙`**<br>**`+80 XP`** |
| `bootcamp_2_vantage_dice` | **第二课：交战开火、二层高台破隐与四步投骰**<br>*(Engage, `▲ 2F` Vantage & 4-Step Dice)* | 地图：`volkus` 南侧双层废墟楼；我方：`aod_intercession` 星际战士神射手 + 战士；敌方：1 名躲在 1F 轻掩体后的 `▼ 隐蔽` 异端枪手（4 HP）。 | 1. 切换特工命令为 **`▲ 交战`**；<br>2. 攀爬登上 **`▲ 2F` 二层制高点**（直观演示俯射破除轻掩体隐蔽，同时提示防御方自动保留掩体骰）；<br>3. 在 `ShootingModal` 完成四步投骰（或体验 `⚡ 快投`）击倒目标。 | **`+200 🪙`**<br>**`+100 XP`** |
| `bootcamp_3_melee_objective` | **第三课：冲锋拼刀、格挡与主任务夺点**<br>*(Charge, Strike/Parry Duel & VP Win)* | 地图：`fenris_rig` 中央平台；我方：`ork_kommandos` 兽人特战老大（大砍刀）+ 特战小子；敌方：1 名残血守点卫兵立于目标点 B。 | 1. 发起 `冲锋 (Charge)` 切入敌方 `1"` 控制区；<br>2. 在 `MeleeModal` 体验 **劈砍（Strike）与格挡（Parry）** 交替结算击倒守军；<br>3. 激活友军占领目标点 B 达成胜分直接获胜！ | **`+250 🪙`**<br>**`+120 XP`**<br>+ 专属底座 **`pedestal_aquila_gold`**（*神圣双头鹰金环底座*） |

- **自由重温与老兵直通**：
  - 任意关卡可随时点击 `🔄 重温教学` 反复练习（已首通关卡每日重温前 3 次奖励 `+15 XP / 0 🪙`，杜绝死刷第一关脚本漏洞）。
  - Tab 2 顶部与设置浮层均提供 **`跳过引导 (老兵直通)`** 一键开关：开启后普通对局不再弹出新手聚光灯，但玩家依然可以随时进入训练营打满 3 关拿走全部 `600 🪙 + 300 XP + 专属金环底座`！

---

### 2.4 指挥官等级（`Lv.1 ~ Lv.30`）与可持续军功金币经济数学模型

1. **升级经验曲线（`Lv.1 -> Lv.30`）**：
   - 对任意当前等级 $L \in [1, 29]$，升至 $L+1$ 级所需经验为线性温和递增公式：
     $$\text{XP}_{\text{req}}(L) = 100 + 45 \times (L - 1)$$
     即：`Lv.1→2` 需 `100 XP`，`Lv.2→3` 需 `145 XP`，`Lv.5→6` 需 `280 XP`，`Lv.15→16` 需 `730 XP`，`Lv.29→30` 需 `1360 XP`。
   - **升级里程碑金币奖励（`getLevelUpGoldReward(newLevel)`）**：
     - 普通升级（非 5 倍数级）：每次升级奖励 **`+100 🪙`**。
     - 5 级大里程碑（`Lv.5 / 10 / 15 / 20 / 25 / 30`）：奖励 **`100 + (newLevel / 5) * 50` 🪙**（即 `Lv.5: +150🪙`, `Lv.10: +200🪙`, `Lv.15: +250🪙`, `Lv.20: +300🪙`, `Lv.25: +350🪙`, `Lv.30: +400🪙` +「暗黑银河最高元帅」纪念头衔）。
   - **满级溢出转化（`Lv.30` Prestige Supply）**：达到 `Lv.30` 后，每累计满 `200 XP` 自动循环转化为 **`+50 🪙`** 战备补给金，保证满级老玩家经验永不作废。

2. **全模式单局结算公式（`settleActivityRewards`）**：

| 玩法类型 | 结果 / 条件 | 基础军功金币 (`🪙`) | 战术表现加成 (`🪙`) | 指挥官经验 (`XP`) | ELO 变动 |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **排位 / 标准对战**<br>*(老兵 AI / 联机房 PVP)* | **胜利 (Win)** | `+150 🪙` | `min(60, playerVp * 5)` | `+130 XP` | `+28` (+连胜加成 `<=12`) |
| **排位 / 标准对战**<br>*(新兵 AI / 同屏 2P)* | **胜利 (Win)** | `+120 🪙` | `min(60, playerVp * 5)` | `+110 XP` | 新兵 AI `+18` / 同屏 `0` |
| **全部完整对战** | **平局 (Draw)** | `+75 🪙` | `min(60, playerVp * 5)` | `+75 XP` | `+4` (排位) |
| **全部完整对战** | **战败 (Loss，非 TP1 空投)** | `+50 🪙` | `min(60, playerVp * 5)` | `+55 XP` | 老兵 `-14` / 新兵 `-18` |
| **防摆烂保护** | **TP1 秒投降** (`turningPoint <= 1 && playerVp === 0 && enemyKills === 0 && reason === 'resign_player'`) | **`0 🪙`** | `0 🪙` | **`0 XP`** | 正常扣分（排位） |
| **实战残局闯关 (3关)** | **首次破局** | **`+150 🪙`** | — | **`+90 XP`** | **`+15`** |
| **实战残局闯关** | **重复破局**（每日限前 3 次） | `+15 🪙` | — | `+20 XP` | `0` |

3. **《皇室战争》式每日三胜战备箱（`每日三胜战备箱`）**：
   - 无任何倒计时锁箱或付费加速暗黑模式！按本地自然日 `YYYY-MM-DD` 自动重置 `dailyWinCount = 0`（任意 PVE 对战胜利、联机/同屏对战胜利、或首次通关训练营/残局均计入今日胜场）：
     - **今日第 1 胜（青铜弹药箱）**：额外发放 **`+80 🪙 + 40 XP`**
     - **今日第 2 胜（白银军械箱）**：额外发放 **`+120 🪙 + 60 XP`**
     - **今日第 3 胜（圣金圣物箱）**：额外发放 **`+200 🪙 + 100 XP`**
   - **首日经济体验验算**：新玩家建号领 `200 🪙` → 6 分钟打完 3 关训练营（`+600 🪙 + 300 XP`，连升至 `Lv.3` 再领 `+200 🪙` 升级金）→ 此时手握 **`1,000 🪙`**，**首日前 10 分钟即可自由解锁第 1 支心仪新小队（`600~1000 🪙`）或购入全套战团涂装**；此后每日轻松打满三胜箱即可稳定入账 **`~850–950 🪙`**，平均每 1~2 天解锁一支新杀戮小队或稀有特效皮肤，节奏爽快且长线耐玩。

---

## 第三章：双长线生命周期扩展系统（100% 零数值平衡影响）

### 3.1 (A) 杀戮小队解锁体系（`队伍解锁机制`）— 精确 `RosterVariantId` 对照表

> **代码库 ID 100% 核验说明**：以下 9 个 `RosterVariantId` 与 8 个 `FactionId` 均已逐行核对 `src/types/game.ts:9-28` 与 `src/data/factions.ts:3964-4039`，严禁使用任何虚构别名。

| 解锁梯队 | 精确 `RosterVariantId` | 精确 `FactionId` | 官方中文名称 | 战术原型与特色 | 解锁价格 (`🪙`) | 默认解锁 |
| :--- | :--- | :--- | :--- | :--- | :---: | :---: |
| **免费首发 1** | `aod_intercession` | `angels_of_death` | **死亡天使 · 星际战士** | 6 人全能精英标杆：阿斯塔特双射/双砍、铁光环连长、战团战术灵活切换 | **`0 🪙`** | ✅ 默认拥有 |
| **免费首发 2** | `sw_wolf_scouts` | `space_wolves` | **太空野狼 · 狼群侦察兵** | 6 人风暴潜行突袭：召唤 6" 元素风暴遮蔽火线、携芬里斯巨狼猎杀 | **`0 🪙`** | ✅ 默认拥有 |
| **免费首发 3** | `ork_kommandos` | `kommandos` | **兽人特战兵 · 绿皮突击队** | 8 人花式诡计奇袭：隐蔽态直接冲锋、破墙锤穿实心墙、炸弹史奎格自爆 | **`0 🪙`** | ✅ 默认拥有 |
| **T1 入门扩展** | `sw_strike_pack` | `space_wolves` | **太空野狼 · 动力甲猎杀群** | 6 人重甲狂野冲锋：鲁斯之子冲锋狂怒加成 + 风暴盾硬撼（野狼第二编制） | **`600 🪙`** | 🔒 金币招募 |
| **T1 入门扩展** | `pm_bubonic` | `plague_marines` | **死亡守卫 · 瘟疫战帮** | 6 人高容错铁桶推进：5+ 恶心顽强免伤、施毒减伤、腐蝇毒雾守点 | **`800 🪙`** | 🔒 金币招募 |
| **T2 进阶协同** | `admech_clade` | `hunter_clade` | **机械神教 · 猎杀支队** | 7 人教条切换刺杀：每轮切换万机指令、全知测绘破掩体、跨音速双剑收割 | **`1000 🪙`** | 🔒 金币招募 |
| **T2 进阶协同** | `tau_pathfinders` | `pathfinders` | **钛帝国 · 探路者与潜行队** | 7 人超远火力协同：标记光束叠层增伤、磁轨步枪恐怖穿甲、无人机护主 | **`1200 🪙`** | 🔒 金币招募 |
| **T3 哈米吉多顿传奇** | `lotd_spectral` | `legion_of_the_damned` | **咒缚军团** | 8 人(2场上+6预备)幽魂降临：每轮具现 2 名亡火军团、亡火升腾、免受伤减速 | **`1500 🪙`** | 🔒 金币招募 |
| **T3 哈米吉多顿传奇** | `ork_nobz_mob` | `nobz_mob` | **兽人老大队** | 8 人(5老大+3屁精)重型暴徒：暴躁指示物 `1D6`/`+1D3` 抉择、屁精双射与 8 官方团策 | **`1500 🪙`** | 🔒 金币招募 |

**核心体验保障规则**：
1. **“先看图鉴再解锁”**：军械库中所有未解锁小队均开放完整的特工列表、武器面板（点击特工头像直接弹出 `OperativeDetailModal`）、阵营专属规则、子教条与全部战略/交火团策卡预览。
2. **首局即享全阵营对手生态**：AI 匹配对手、3 关训练营、3 关实战残局可自由使用全部 9 支编制；同屏双人热座（`mode === 'pvp'`）中，2P 红方同样共享本机已解锁编制池（并提供“随机体验周免展示”或已解锁池选择）。

---

### 3.2 (B) 皮肤与风格化系统（`src/data/cosmetics.ts` 完整目录与零膨胀算法）

全部外观配置严格隔离在 `src/data/cosmetics.ts` 与渲染层（`pixelSprites.ts`、`particleVfx.ts`、`BattlefieldCanvas.tsx`、`PixelDiceRoller.tsx`），**绝不被 `src/engine/combat.ts` 或 `src/engine/geometry.ts` 引用（由 `INV-10` 静态门禁强制守护）**。

#### 1. 小队涂装与战团徽记（`TEAM_SKINS`：默认 1 套 + 8 阵营 × 2 套 = 17 套）
采用参考仓库 `LittleJS/src/engineDraw.js`（`tintImageData` MIT 模式）改进的 **亮度保护离屏色板烘焙算法（`bakeSkinTintedCanvas`）**：
- **算法原理**：在 `getOperativeBoardSprite(tmpl, frame, renderScale, skinId)` 与 `getOperativeDataUrl(tmpl, facingLeft, skinId)` 首次生成缓存时（缓存键升级为 `${tmpl.templateId}_${skinId || 'skin_default'}_${hdImg ? 'hd' : 'proc'}_${frame}_s${renderScale}`），读取离屏像素 `r, g, b, a`：
  - 若 `a < 16`（透明背景）、或归一化感知亮度 $Y = (0.299r + 0.587g + 0.114b)/255 < 0.13$（保留纯黑漫画勾线清晰度！）、或 $Y > 0.91$（保留高光白点与眼部锐度！），则原样保留像素；
  - 对中间色调像素（$0.13 \le Y \le 0.91$），转换至 HSL 应用 `hueShiftDeg` / `satScale` 并按 `tintStrength`（`0.28 ~ 0.48`）线性混合目标战团主色 `tintHex` 与高光补偿 `additiveHex`。
  - **性能指标**：仅在某特工首次穿戴某皮肤出场时烘焙 1 次（耗时 `< 1.5 ms`），战中每帧依旧走原生 `ctx.drawImage(spriteInfo.canvas, ...)`，**运行时帧耗时增量为 `0.00 ms`，包体 PNG 增量为 `0 KB`**！

| 皮肤 ID | 适用 `FactionId` | 中文名称 | 价格 (`🪙`) | 视觉色板参数摘要 (`tintHex` / `hueShiftDeg` / `badgeAccent`) |
| :--- | :--- | :--- | :---: | :--- |
| `skin_default` | `'all'`（全阵营默认） | **标准战团原厂涂装** | `0 🪙` | 原版高清立绘配色 |
| `skin_aod_imperial_gold` | `angels_of_death` | **帝国圣金禁卫** | `450 🪙` | `#ffd54f` 圣金精金甲 + 绯红肩缘 (`hueShift: +175°`, `tint: 0.42`) |
| `skin_aod_raven_obsidian` | `angels_of_death` | **暗鸦黑甲潜影** | `350 🪙` | `#263238` 哑光黑曜石降饱和 (`satScale: 0.25`, `tint: 0.38`) + 冷白鹰徽 |
| `skin_sw_frost_13th` | `space_wolves` | **芬里斯冰霜十三连** | `400 🪙` | `#4dd0e1` 极寒冰川青蓝 (`hueShift: -18°`, `tint: 0.38`) + 霜白符文 |
| `skin_sw_blood_maw` | `space_wolves` | **血爪赤狼猎群** | `350 🪙` | `#c62828` 铁锈暗红猎杀战纹 (`hueShift: +145°`, `tint: 0.36`) |
| `skin_pm_pallid_hand` | `plague_marines` | **苍白腐疫卫队** | `400 🪙` | `#dfd8c0` 叛乱前象牙白骨陶钢 (`satScale: 0.38`, `tint: 0.44`) + 铜绿锈迹 |
| `skin_pm_glooming_lords` | `plague_marines` | **幽暗腐沼领主** | `350 🪙` | `#1f2a24` 深渊黑绿重甲 + `#76ff03` 剧毒荧光饰边 |
| `skin_kom_blood_axes` | `kommandos` | **血斧迷彩特遣** | `350 🪙` | `#a93226` 废墟赤褐战术迷彩 (`hueShift: -55°`, `tint: 0.35`) |
| `skin_kom_sneaky_purple` | `kommandos` | **紫影潜行小子** | `400 🪙` | `#8e24aa` 传说潜行皇家紫（“没人见过紫色兽人！” `hueShift: +165°`, `tint: 0.40`） |
| `skin_nobz_bad_moons` | `nobz_mob` | **恶月黄金牙豪门** | `450 🪙` | `#fbc02d` 炫富明黄重甲板 (`hueShift: +42°`, `tint: 0.44`) |
| `skin_nobz_evil_sunz` | `nobz_mob` | **邪日赤红飙客** | `400 🪙` | `#e53935` 红色跑得快烈焰红甲 (`hueShift: -12°`, `tint: 0.40`) |
| `skin_adm_metallica` | `hunter_clade` | **米塔利卡纯白神机** | `400 🪙` | `#eceff1` 圣洁白袍 (`satScale: 0.22`, `tint: 0.46`) + 赤铜义体 |
| `skin_adm_ryza_plasma` | `hunter_clade` | **莱扎等离子橙袍** | `350 🪙` | `#fb8c00` 莱扎铸造世界炽橙长袍 (`hueShift: +28°`, `tint: 0.38`) |
| `skin_tau_farsight` | `pathfinders` | **远见赤色黎明** | `450 🪙` | `#b71c1c` 远见飞地黎明深红 + 炭灰装甲 (`hueShift: -24°`, `tint: 0.40`) |
| `skin_tau_sacea` | `pathfinders` | **萨西亚都市幽蓝** | `350 🪙` | `#3949ab` 萨西亚猎群都市钢蓝 (`hueShift: +185°`, `tint: 0.38`) |
| `skin_lotd_warp_emerald` | `legion_of_the_damned` | **幽冥碧火咒缚** | `500 🪙` | `#00e676` 亚空间碧绿魂火与幽青骸骨 (`hueShift: +110°`, `tint: 0.38`) |
| `skin_lotd_ashen_revenant` | `legion_of_the_damned` | **灰烬白骨复仇者** | `400 🪙` | `#cfd8dc` 苍白骨甲 + `#ab47bc` 紫罗兰余烬 (`tint: 0.36`) |

#### 2. 微缩玻璃底座皮肤（`PEDESTAL_STYLES`：共 6 款）
在 `BattlefieldCanvas.tsx` Pass 8A（`L2255-2300`）绘制，**严格遵守两大物理红线**：
1. 几何半径 100% 复用 `getBaseEllipsePx(op.template.baseSize)` 返回的 `{ rx, ry }`，绝不外扩碰撞框；
2. 中心玻璃填充透明度 **`centerAlpha <= 0.22`**（未选中态 `0.14~0.16`，选中态 `<= 0.22`），确保脚下地形、目标点与 `脚下区域透视条` 永远清晰可见。

| 底座 ID | 中文名称 | 获取方式 / 价格 | 程序化 Canvas 绘制细节 | `centerAlpha` |
| :--- | :--- | :---: | :--- | :---: |
| `pedestal_tactical_glass` | **标准战术玻璃底座** | 默认免费 (`0 🪙`) | 经典半透玻璃填充 + 敌我清晰单环 + 中心十字准星 | `0.14` |
| `pedestal_aquila_gold` | **神圣双头鹰金环底座** | **新兵训练营第 3 关首通赠送**（商店亦标 `500 🪙` 防漏） | 双层帝皇鎏金外环 + 东南西北 4 枚微雕鹰翼刻度线 | `0.15` |
| `pedestal_warp_balefire` | **亚空间幽炎光环** | `550 🪙` | 紫青渐变虚线秘法内环 + 外沿柔和幽光描边 | `0.16` |
| `pedestal_ork_scrap_saw` | **兽人废铁锯齿底座** | `450 🪙` | 8 颗铆钉圆点 + 黄黑警示斜纹锯齿外沿 | `0.15` |
| `pedestal_fenris_rune` | `芬里斯寒霜符文环` | `450 🪙` | 6 枚冰晶菱形角标 + 冰蓝高光内切椭圆 | `0.15` |
| `pedestal_mechanicus_cog` | **万机神教齿轮刻度** | `450 🪙` | 12 齿机械教齿轮刻度外圈 + 黄铜细内环 | `0.14` |

#### 3. 战斗命中粒子与骰子皮肤套装（`COMBAT_VFX_STYLES`：共 5 套）
在 `src/renderer/particleVfx.ts` 实现 `LittleJS` 风格的固定容量环形缓冲粒子池 **`BattleParticlePool`（上限 160 粒子，零 GC 分配）**，当 `state.effects` 新增 `beam` / `slash` / `explosion` / `damage` 时按 `fx.id` 去重触发爆发粒子，并与 `BattlefieldCanvas.tsx` 现有的 `needsFastRaf` 智能帧率器联动（有活跃粒子时 60fps，消散后自动回落 10fps）；同时向 `PixelD6Cube` 注入 `dice-skin-*` 主题类：

| 特效套装 ID | 中文名称 | 价格 (`🪙`) | 战场粒子特效表现 | 配套 `PixelD6Cube` 骰子皮肤类与音效差分 |
| :--- | :--- | :---: | :--- | :--- |
| `vfx_standard` | **标准战术火控 (默认)** | `0 🪙` | 经典弹道曳光、十字斩痕与受击白闪 | `dice-skin-standard`（经典象牙/精钢像素骰） |
| `vfx_plasma_arc` | **暴击电浆火花 + 等离子蓝骰** | `500 🪙` | 命中/暴击迸发 `lighter` 叠加态青白电弧飞溅火花尾迹 | `dice-skin-plasma`（过载幽蓝发光边框骰 + 高频电浆扫频音） |
| `vfx_waaagh_shockwave` | **WAAAGH! 震波 + 兽人赤铁骰** | `500 🪙` | 爆炸/近战命中扩散锯齿冲击波环 + 赤橙废铁火星 | `dice-skin-ork`（赤红铆钉重铁骰 + BitCrush 重低音砸击） |
| `vfx_imperial_sanctified` | **帝皇圣焰雷霆 + 圣金鹰骰** | `600 🪙` | 暴击/格挡迸发鎏金闪电光点与圣洁十字星芒 | `dice-skin-gold`（皇家圣金黑点骰 + 金属圣咏和弦音） |
| `vfx_warp_soulfire` | **幽冥碧火残影 + 咒缚骸骨骰** | `550 🪙` | 射束/斩击附带碧绿-紫罗兰漂浮魂火余烬 | `dice-skin-bone`（焦黑骨白碧火点数骰 + 幽冥滤波回响） |

#### 4. 杀戮区地图风格化主题（`MAP_THEMES`：共 4 套）
在 `BattlefieldCanvas.tsx` 的 `drawStaticGroundAndTerrains` 中通过纯函数 `applyMapThemePalette(kz.groundPalette, mapThemeId)` 转换地面与掩体顶面色板，并将 `mapThemeId` 拼入 `staticCacheKey`（`L1181`：`${kz.id}|${mapThemeId}|${viewMode}|...`），**保持静态地形 100% 离屏缓存零重绘损耗**，同时叠加 `<= 24` 颗极轻量环境氛围微粒（绝不改变任何 `TerrainFeature` 几何坐标或视线规则）：

| 地图主题 ID | 中文名称 | 价格 (`🪙`) | 色板变换与环境微粒表现 |
| :--- | :--- | :---: | :--- |
| `map_theme_classic` | **经典暗黑战锤 (默认)** | `0 🪙` | 各杀戮区原厂美术调色板 |
| `map_theme_armageddon_ash` | **哈米吉多顿赤红灰烬风暴** | `500 🪙` | 焦土赤褐地面混色 + 缓慢斜向飘散的橙红余烬火星 |
| `map_theme_fenris_polar` | **芬里斯极夜寒霜** | `500 🪙` | 极夜深蓝岩板混色 + 掩体冷白霜边 + 轻柔冰晶雪尘 |
| `map_theme_hive_acid_neon` | **巢都霓虹酸雨** | `550 🪙` | 下巢暗青黑底色 + 青绿/琥珀高对比警示线 + 细微斜向酸雨丝 |

---

## 第四章：Web + 微信小程序/小游戏双端统一架构（`兼顾多端服务`）

### 4.1 `src/platform/` 九大模块精确接口契约

全库业务层（`src/data/`、`src/engine/`、`src/renderer/`、`src/components/`、`src/App.tsx`）**严禁直接访问浏览器专有或微信专有全局对象**，所有跨端能力统一经由 `src/platform/` 单一出口调用：

```ts
// 1. src/platform/types.ts
export type RuntimePlatformKind = 'web' | 'web_standalone' | 'wx_webview' | 'wx_minigame';

export interface SafeAreaMetrics {
  safeTopPx: number;
  safeBottomPx: number;
  capsuleTopPx: number;
  capsuleBottomPx: number;
  capsulePadRightPx: number; // 右上角胶囊避让总宽度（Web 默认为 0，微信真机约 96~104px）
}

export interface ApiResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
  offline?: boolean; // file:// 或无后端静态托管时为 true，调用方据此走本地优雅降级
}

export interface AuthSession {
  uid: string;
  authMode: 'guest' | 'web_account' | 'wechat';
  token?: string;
  nickname?: string;
  accountHandle?: string;
}

export interface ShareInvitePayload {
  roomCode?: string;
  title: string;
  query?: string;
}

export interface WebAudioLikeContext {
  readonly currentTime: number;
  readonly state: 'suspended' | 'running' | 'closed';
  readonly destination: AudioNode;
  resume(): Promise<void>;
  suspend?(): Promise<void>;
  createOscillator(): OscillatorNode;
  createGain(): GainNode;
  createBiquadFilter?(): BiquadFilterNode;
  createBuffer?(numOfChannels: number, length: number, sampleRate: number): AudioBuffer;
  createBufferSource?(): AudioBufferSourceNode;
}
```

| 模块文件路径 | 必须导出的核心函数 / 单例方法 | 双端行为与防坑实现细则 |
| :--- | :--- | :--- |
| `src/platform/env.ts` | `detectPlatformKind(): RuntimePlatformKind`<br>`isOfflineStandalone(): boolean`<br>`getApiBaseUrl(): string` | 安全判断 `typeof window` / `typeof wx` / `GameGlobal` / `location.protocol === 'file:'` / `__wxjs_environment === 'miniprogram'` 或 URL `?wxEnv=miniprogram`。在 Node/Vitest 下安全返回 `'web'`。读取 `import.meta.env?.VITE_API_BASE_URL ?? ''`。 |
| `src/platform/storage.ts` | `platformStorage.getItem(key): string \| null`<br>`platformStorage.setItem(key, val): void`<br>`platformStorage.removeItem(key): void`<br>`platformStorage.getJson<T>(key, fallback): T`<br>`platformStorage.setJson<T>(key, val): void` | 优先检测 `wx.getStorageSync/setStorageSync`（仅小游戏运行时），**显式将 `raw === '' || raw === undefined` 归一化为 `null`**（修复 `weapp-adapter` 空字符串陷阱）；Web/WebView 走 `try/catch` 包装的 `localStorage`，若隐私模式抛 `SecurityError` 或处于 Vitest 无 DOM 环境，自动平滑回退至进程内 `Map<string, string>`。 |
| `src/platform/apiClient.ts` | `apiClient.request<T>(path, init?): Promise<ApiResult<T>>`<br>`apiClient.requestExternalJson<T>(url, init): Promise<T>`<br>`apiClient.createRoom(hostMeta)`<br>`apiClient.getRoom(code)`<br>`apiClient.joinRoom(code, guestMeta)`<br>`apiClient.pushRoomState(code, gameState)` | 自动拼接 `getApiBaseUrl()` 与 `Authorization: Bearer <token>`；`file://` 或网络不可达时绝不抛出未捕获异常，统一返回 `{ ok: false, offline: true, error: '...' }`；小游戏环境自动走 `wx.request` Promise 封装；`requestExternalJson` 专供 `src/engine/llmAi.ts` 调用 OpenAI 兼容接口。 |
| `src/platform/auth.ts` | `platformAuth.getSession(): AuthSession`<br>`platformAuth.bootstrapFromUrlOrWx(): Promise<AuthSession>`<br>`platformAuth.loginWebAccount(handle, passcode): Promise<ApiResult<...>>`<br>`platformAuth.loginWeChatNative(): Promise<ApiResult<...>>`<br>`platformAuth.syncProfileToCloud<T>(profile: T): Promise<ApiResult<T>>`<br>`platformAuth.logoutToGuest(): AuthSession` | 启动时自动检查 URL 查询参数 `?wxTicket=xxx`：若存在则调用 `POST /api/auth/wx-ticket-exchange` 换取长期会话 Token 并用 `history.replaceState` 擦除 URL 中的一次性 Ticket 防转发泄露；无 Ticket 时维持本地 `guest_<id>` 或已登录会话。 |
| `src/platform/audio.ts` | `platformAudio.getContext(): WebAudioLikeContext \| null`<br>`platformAudio.unlockOnFirstGesture(): void` | 按序探测标准 `AudioContext` → `webkitAudioContext` → `wx.createWebAudioContext()`；注册一次性 `pointerdown/touchstart/keydown` 解锁 `resume()`；监听 `visibilitychange` 与 `wx.onAudioInterruptionEnd` 自动恢复被来电/切后台挂起的音频上下文。 |
| `src/platform/viewport.ts` | `platformViewport.getSafeAreaMetrics(): SafeAreaMetrics`<br>`platformViewport.installSafeAreaCssVars(): SafeAreaMetrics`<br>`platformViewport.getSize(): { width: number; height: number }`<br>`platformViewport.observeResize(el, cb): () => void`<br>`platformViewport.trySetPointerCapture(target, pointerId): void`<br>`platformViewport.createOffscreenCanvas(w, h): HTMLCanvasElement`<br>`platformViewport.createImage(): HTMLImageElement \| null` | 解析 URL 注入的 `?capTop=&capBottom=&capRight=&safeTop=&safeBottom=` 或原生 `wx.getMenuButtonBoundingClientRect()`，向 `:root` 写入 `--kt-safe-top`、`--kt-safe-bottom`、`--kt-capsule-pad-right`、`--kt-capsule-bar-h`；`observeResize` 在无 `ResizeObserver` 时自动回退 `resize` 监听；`trySetPointerCapture` 安全吞掉不支持环境或折屏取消异常。 |
| `src/platform/share.ts` | `platformShare.getBootRoomInviteCode(): string \| null`<br>`platformShare.publishRoomShareMeta(payload: ShareInvitePayload): void`<br>`platformShare.copyOrShareRoomInvite(roomCode: string): Promise<{ copied: boolean; message: string }>` | 启动解析 `?room=1234` 自动填入约战加入框；在微信 `<web-view>` 内调用 `wx.miniProgram?.postMessage({ data: { type: 'KT_SHARE_ROOM', roomCode, title } })` 更新原生壳转发卡片；在 Web 端复制带 `?room=1234` 的完整邀请链接并带剪贴板降级提示。 |
| `src/platform/index.ts` | `export const platform = { env, storage, apiClient, auth, audio, viewport, share }` | 统一聚合导出，供全库按 `import { platform } from '../platform'` 使用。 |

---

### 4.2 微信小程序原生壳工程规范（`wechat-miniprogram/`，主包 `< 120 KB`）

采用生产级 **`<web-view>` 原生壳 + H5 同源部署（方案 A）**，100% 零重写保留全部 React UI 与 3× Retina Canvas 表现，主包体积控制在 `60~110 KB`（远低于微信小程序 `2 MB` 红线）：

```text
wechat-miniprogram/
├── project.config.json        # appid 占位、es6: true、enhance: true、minified: true
├── app.json                   # pages: ["pages/game/index"]、window: { navigationStyle: "custom", backgroundColor: "#14181f" }
├── app.js                     # onLaunch 采集胶囊安全区 metrics + 静默 wx.login 换取 wxTicket
├── app.wxss                   # 全屏暗黑底色 #14181f 防加载白闪
├── utils/
│   ├── safeArea.js            # 调用 wx.getWindowInfo() 与 wx.getMenuButtonBoundingClientRect() 计算 capRight / safeTop / safeBottom
│   └── auth.js                # 调用 wx.login() + wx.request POST /api/auth/wx-login 换取 60s 一次性 wxTicket（失败则降级 offlineMode=1）
└── pages/
    └── game/
        ├── index.json         # { "navigationStyle": "custom", "disableScroll": true }
        ├── index.wxml         # 正常态渲染 <web-view src="{{webViewUrl}}" bindmessage="onWebViewMessage" binderror="onWebViewError" />；断网/未配域名态渲染原生离线引导卡片与重试按钮
        ├── index.wxss         # 离线兜底面板暗黑金边战锤风格样式
        └── index.js           # 拼接 H5_ENTRY_URL + ?wxEnv=miniprogram&wxTicket=...&capRight=...&safeTop=...&safeBottom=...&room=...；onWebViewMessage 缓存最新 roomCode；onShareAppMessage 返回 path: '/pages/game/index?room=' + roomCode
```

### 4.3 微信小游戏适配桥接工程规范（`wechat-minigame/`，主包 `< 4 MB`）

面向个人主体或纯微信小游戏赛道提供开箱即用的轻量桥接骨架 `wechat-minigame/`（参考 `/home/antigravity/reference-repos/wechat/weapp-adapter` 与 `miniprogram-game-quickstart` MIT 模式）：
- `wechat-minigame/project.config.json`（`compileType: "game"`）
- `wechat-minigame/game.json`（`deviceOrientation: "portrait"`，预留 `subpackages: [{ "name": "sprites", "root": "subpackages/sprites/" }]` 分包扩展点）
- `wechat-minigame/adapter/weapp-bridge.js`：封装主屏 `wx.createCanvas()`、离屏 `wx.createOffscreenCanvas({ type: '2d' })`、`wx.createWebAudioContext()`、`wx.getStorageSync` 空串转 `null` 归一化及 `wx.onShareAppMessage` 注册器。
- `wechat-minigame/game.js`：首行加载 `adapter/weapp-bridge.js`，挂载 `GameGlobal.__KT_WX_MINIGAME_BRIDGE__` 并引导核心战棋画布与平台状态自检面板运行。

---

### 4.4 统一后端 API 中间件规范（`server/apiMiddleware.ts`）

将原 `vite.config.ts` 内的内存房间插件抽离并升级为独立零外部依赖模块 **`server/apiMiddleware.ts`**（既由 `vite.config.ts` 的 `configureServer` / `configurePreviewServer` 挂载，也可直接被 Node HTTP 服务器或 Cloudflare Worker 适配层调用）：

| HTTP 方法与路由 | 请求体 (JSON) | 响应体 (JSON) | 业务逻辑与安全约束 |
| :--- | :--- | :--- | :--- |
| `POST /api/auth/guest` | `{ clientUid?: string, nickname?: string }` | `{ ok: true, uid, authMode: 'guest', token }` | 签发或续期游客会话 Token |
| `POST /api/auth/login` | `{ handle: string, passcode: string, localProfile?: CommanderAccountProfile }` | `{ ok: true, uid, authMode: 'web_account', token, profile }` | 校验 `handle`（3~24 字符）与口令哈希（Node 内置 `node:crypto` `scryptSync`/`createHash`，零 npm 依赖）；不存在则自动注册；若携带 `localProfile` 则执行服务端单调并集合并返回合并后档案 |
| `POST /api/auth/wx-login` | `{ code: string, apiBase?: string }` | `{ ok: true, wxTicket, expiresIn: 60, uid }` | 小程序原生壳调用：若配置了环境变量 `WX_APPID` 与 `WX_SECRET` 则请求微信 `jscode2session`，否则在开发/沙盒态按 `code` 派生确定性沙盒 `wx_<hash>` UID，签发 60 秒一次性 `wxTicket`（用后即焚） |
| `POST /api/auth/wx-ticket-exchange` | `{ wxTicket: string, localProfile?: CommanderAccountProfile }` | `{ ok: true, uid, authMode: 'wechat', token, profile }` | H5 `<web-view>` 启动后用一次性 `wxTicket` 兑换长期 Bearer Token 并合并云端档案 |
| `GET /api/profile/:uid` | —（校验 `Authorization` 头或同 UID） | `{ ok: true, profile }` | 读取云端存档快照 |
| `PUT /api/profile/:uid`<br>& `POST /api/profile/sync` | `{ profile: CommanderAccountProfile }` | `{ ok: true, profile }` | 校验并持久化合并玩家最新等级、军功金币、已解锁小队与穿戴皮肤 |
| `POST /api/rooms/create`<br>`GET /api/rooms/:code`<br>`POST /api/rooms/:code/join`<br>`POST /api/rooms/:code/state` | 100% 兼容现有房间协议（扩展携带双方 `cosmetics` 与 `commanderMeta`） | `{ ok: true, room }` | 保留全部现有 4 位房号联机功能，增加过期房间（`> 2 小时` 无活动）自动清理防内存泄漏 |

---

## 第五章：SWAP 并行研发模块切分与左移（Shift-Left）工程门禁规范

### 5.1 零重叠文件所有权矩阵（SWAP Wave 2 → Wave 3 → Wave 4）

> **SWAP 并行调度铁律**：同一波次（Wave）内的所有 Author Worker **拥有完全互斥的文件集合（交集 = $\varnothing$）** 且同波次平行模块间**零未落地跨模块导入**；每个 Author 完成后必须交由对应独立 Peer Verifier 跑通单测与类型检查，方可汇入下一波次。

#### Wave 2：三大零耦合基础底座（3 路 Author 并行 + 3 路 Peer Verifier）

| 模块代号 | 独占新增/修改文件清单（Owned Files） | 严禁触碰文件（Forbidden） | 对外契约与 Verifier 验收标准 |
| :--- | :--- | :--- | :--- |
| **W2-1**<br>`author-platform`<br>→ `verifier-platform` | - `src/platform/types.ts` *(新)*<br>- `src/platform/env.ts` *(新)*<br>- `src/platform/storage.ts` *(新)*<br>- `src/platform/apiClient.ts` *(新)*<br>- `src/platform/auth.ts` *(新)*<br>- `src/platform/audio.ts` *(新)*<br>- `src/platform/viewport.ts` *(新)*<br>- `src/platform/share.ts` *(新)*<br>- `src/platform/index.ts` *(新)*<br>- `server/apiMiddleware.ts` *(新)*<br>- `vite.config.ts` *(改：接入 `server/apiMiddleware.ts`)*<br>- `wechat-miniprogram/**` *(新：完整小程序壳)*<br>- `wechat-minigame/**` *(新：完整小游戏桥接壳)*<br>- `src/__tests__/platform_and_api.test.ts` *(新)* | `src/types/game.ts`、`src/data/**`、`src/engine/**`、`src/renderer/**`、`src/components/**`、`src/App.tsx`、`src/index.css`、`package.json` | 1. 完整实现第四章 §4.1~§4.4 所有导出签名与 REST 路由；<br>2. `wechat-miniprogram/` 总体积 `< 120 KB`，JSON/JS 语法合法；<br>3. `platform_and_api.test.ts` 覆盖：空串 `"" -> null` 存储归一化、Web 账号注册登录、`wxTicket` 一次性兑换重放拦截、档案并集合并、房间 CRUD、`--kt-capsule-pad-right` 计算；<br>4. `npx tsc -b && npm test` 全绿。 |
| **W2-2**<br>`author-cosmetics-vfx`<br>→ `verifier-cosmetics-vfx` | - `src/data/cosmetics.ts` *(新)*<br>- `src/renderer/particleVfx.ts` *(新)*<br>- `src/renderer/pixelSprites.ts` *(改：支持可选 `skinId?: string` 与 `bakeSkinTintedCanvas` 离屏染色缓存)*<br>- `src/components/PixelDiceRoller.tsx` *(改：新增可选 `diceSkinId?: string` 属性)*<br>- `src/__tests__/cosmetics_and_vfx.test.ts` *(新)* | `src/types/game.ts`、`src/platform/**`、`src/data/matchmaking.ts`、`src/components/BattlefieldCanvas.tsx`、`src/components/SetupScreen.tsx`、`src/App.tsx`、`src/index.css` | 1. `cosmetics.ts` 精确收录全部 9 个 `RosterVariantId` 解锁项（3 免费 + 6 金币）、17 套 `TEAM_SKINS`（每阵营 2 套+默认）、6 款 `PEDESTAL_STYLES`（全部 `centerAlpha <= 0.22`）、5 套 `COMBAT_VFX_STYLES`、4 套 `MAP_THEMES`、8 款 `COMMANDER_AVATARS`；<br>2. `pixelSprites.ts` 原有调用方不传 `skinId` 时 100% 向后兼容；<br>3. `BattleParticlePool` 固定上限 160 粒子、无 `NaN`；<br>4. `npx tsc -b && npm test` 全绿。 |
| **W2-3**<br>`author-progression-bootcamp`<br>→ `verifier-progression-bootcamp` | - `src/types/game.ts` *(改：仅在末尾 `GameState` 追加可选 `cosmetics?: MatchCosmeticsLoadout` 与 `bootcampStageId?: string`)*<br>- `src/data/commanderProgression.ts` *(新：100% 纯 TS 无 DOM/Storage 依赖)*<br>- `src/data/bootcamp.ts` *(新：3 关训练营剧本构建器与奖励元数据)*<br>- `src/__tests__/progression_and_bootcamp.test.ts` *(新)* | `src/platform/**`、`src/data/cosmetics.ts`、`src/data/matchmaking.ts`、`src/renderer/**`、`src/components/**`、`src/App.tsx`、`package.json` | 1. `commanderProgression.ts` 零浏览器全局引用（符合 `WX-08`），实现 `Lv.1~30` 经验/升级金、对局/残局/训练营结算、TP1 秒投 0 收益防护、每日三胜战备箱重置与领取、小队/外观金币购买纯函数、离线引继码 `KT2-...` 编解码与校验和、9 队 `getQuickPlayPresetForRoster`；<br>2. `bootcamp.ts` 3 关 `buildState()` 生成合法可玩战局，通过引擎纯函数模拟可 100% 跑通首通条件；<br>3. `npx tsc -b && npm test` 全绿。 |

#### Wave 3：平台收口、4-Tab 大厅 UX 与战场外观集成（3 路 Author 并行 + 3 路 Peer Verifier）

*(前置条件：Wave 2 的 W2-1、W2-2、W2-3 已全部通过验证并合入工作区)*

| 模块代号 | 独占新增/修改文件清单（Owned Files） | 严禁触碰文件（Forbidden） | 对外契约与 Verifier 验收标准 |
| :--- | :--- | :--- | :--- |
| **W3-1**<br>`author-platform-wiring`<br>→ `verifier-platform-wiring` | - `src/data/matchmaking.ts` *(改：接入 `platform.storage` 与 `commanderProgression.ts` v1→v2 桥接，保留原导出函数签名 100% 兼容现有 55 条测试，新增 `loadCommanderAccount` / `saveCommanderAccount` / `settleMatchToCommanderAccount`)*<br>- `src/engine/llmAi.ts` *(改：替换裸 `localStorage` 与 `fetch` 为 `platform.storage` 与 `platform.apiClient.requestExternalJson`)*<br>- `src/engine/sfx.ts` *(改：接入 `platform.audio.getContext()`，升级 `ZzFX` 风格微合成器与 `playWeaponOrVfxAccent` 预设，保留全部原有 `play*` 方法)*<br>- `src/components/useBoardViewport.ts` *(改：接入 `platform.viewport.observeResize` 与 `trySetPointerCapture`)* | `src/components/SetupScreen.tsx`、`src/components/BattlefieldCanvas.tsx`、`src/App.tsx`、`src/index.css` | 1. 彻底消除这 4 个文件中的裸 `localStorage`、`window.AudioContext`、`fetch`、`new ResizeObserver`、`setPointerCapture`；<br>2. 原有 5 个测试文件（55 用例）+ Wave 2 新增测试 100% 全绿。 |
| **W3-2**<br>`author-hub-ui`<br>→ `verifier-hub-ui` | - `src/components/TopAccountBar.tsx` *(新)*<br>- `src/components/AccountAuthModal.tsx` *(新)*<br>- `src/components/ArmoryAndShopPanel.tsx` *(新)*<br>- `src/components/BootcampAndPuzzlesPanel.tsx` *(新)*<br>- `src/components/CommanderCareerPanel.tsx` *(新)*<br>- `src/components/hub-v2.css` *(新：大厅/商店/账号/顶栏专属样式表，遵守 `100vh` 回退与 `--kt-capsule-pad-right`)*<br>- `src/components/SetupScreen.tsx` *(改：重构为 4-Tab Home Hub + `⚡ 快速开战` + 每日三胜战备箱 + `🔧 进阶配装与战术整备` 折叠保留完整 KT3E Step 1/2 + 房间联机改走 `platform.apiClient` & `platform.share` + 动态显示 `KILLZONES.length`)* | `src/App.tsx`、`src/index.css`、`src/components/BattlefieldCanvas.tsx`、`src/components/CombatModals.tsx`、`src/components/GuidedTutorialOverlay.tsx` | 1. `SetupScreenProps` 定义为 `{ onStartBattleState: (st: GameState) => void; accountProfile?: CommanderAccountProfile; onAccountProfileChange?: (next: CommanderAccountProfile) => void }`（可选属性带内部 `loadCommanderAccount()` 兜底，保证与 W3-3 零耦合编译）；<br>2. `SetupScreen.tsx` 零裸 `fetch('/api/...')`、零裸 `localStorage`、零 `window.setTimeout`（改用 `globalThis.setTimeout`）、零硬编码 `"3 张战区地图"`；<br>3. 未解锁小队支持点击查看完整 `OperativeDetailModal` 与团策图鉴。 |
| **W3-3**<br>`author-battle-integration`<br>→ `verifier-battle-integration` | - `src/components/BattlefieldCanvas.tsx` *(改：渲染 `state.cosmetics` 小队涂装、6 款玻璃底座 `centerAlpha <= 0.22`、4 款地图主题拼入 `staticCacheKey`、`BattleParticlePool` 战斗与环境粒子；离屏画布走 `platform.viewport.createOffscreenCanvas`，定时器走 `globalThis.setTimeout`)*<br>- `src/components/CombatModals.tsx` *(改：将 `state.cosmetics?.playerVfxId` 映射的 `diceSkinId` 传入投骰组件)*<br>- `src/components/GuidedTutorialOverlay.tsx` *(改：支持训练营 Stage 1/2/3 聚光灯指引，视口尺寸走 `platform.viewport.getSize()`，修复 L569 `oxlint` 警告)*<br>- `src/App.tsx` *(改：启动挂载 `installSafeAreaCssVars()` 与 `bootstrapFromUrlOrWx()`；持有 `accountProfile` 传给 `SetupScreen`；战局结束展示金币/XP/等级提升/三胜箱奖励横幅并自动触发云端同步；房间轮询与引导存储改走 `platform.*`；修复 L360 与 L516 `oxlint` 警告)*<br>- `src/index.css` *(改：定义 `:root` 安全区变量、所有 `100dvh` 补齐前置 `100vh` 回退、`.battle-topbar .topbar-right-btns` 接入 `--kt-capsule-pad-right`、棋盘容器 `touch-action: none`、新增 4 套像素骰子皮肤 `.dice-skin-*` 样式)* | `src/components/SetupScreen.tsx`、`src/components/hub-v2.css`、`src/data/**`、`src/platform/**` | 1. 战中底座 `getBaseEllipsePx` 尺寸零变化、`centerAlpha <= 0.22`；<br>2. `App.tsx`、`BattlefieldCanvas.tsx`、`GuidedTutorialOverlay.tsx` 零裸 `localStorage`、零裸 `fetch('/api/...')`、零 `oxlint` 警告；<br>3. `npx oxlint --deny-warnings` 达成 **0 warnings, 0 errors**！ |

#### Wave 4：左移工程门禁、单文件打包与全链路验收（`author-qa-gate` → `verifier-release`）

| 模块代号 | 独占新增/修改文件清单（Owned Files） | 核心交付与最终验收红线 |
| :--- | :--- | :--- |
| **W4-1**<br>`author-qa-gate`<br>→ `verifier-release` | - `scripts/lint-game-invariants.mjs` *(新)*<br>- `package.json` *(改：`lint` 与 `build` 强制串联左移门禁)*<br>- `src/__tests__/dual_platform_invariants.test.ts` *(新)* | 1. `package.json` 脚本更新为：<br>   - `"lint": "oxlint --deny-warnings && node scripts/lint-game-invariants.mjs"`<br>   - `"build": "npm run lint && tsc -b && vite build"`<br>   - `"build:standalone": "npm run build && node scripts/bundle-single.mjs"`<br>2. 全量运行 `npm run lint`（0 warnings, 0 errors, 20 条不变量全绿）、`npm test -- --run`（原 55 用例 + 新增双端/经济/训练营/皮肤套件全绿）、`npm run build`、`npm run build:standalone`（核验 `release/kill-team-pixel-standalone.html` 体积 `< 2.2 MB` 且 `wechat-miniprogram/` `< 120 KB`）。 |

---

### 5.2 现存 3 条 `oxlint` `react(set-state-in-effect)` 警告精确修复方案

为确保 `oxlint --deny-warnings` 达到严格的 **`0 warnings, 0 errors`**，W3-3 Worker 必须按以下确定性方案消除现存 3 处警告：

1. **`src/components/GuidedTutorialOverlay.tsx:569`**：
   - **根因**：`useEffect` 内在 `if (!cue)` 分支同步调用了 `setSpotRect(null)`。
   - **修复**：在 `useEffect` 开头仅写 `if (!cue) return;`（移除同步 `setSpotRect(null)`），并在渲染期直接派生 `const activeSpotRect = cue ? spotRect : null;`，所有聚光灯遮罩与瞄准框均读取 `activeSpotRect`。
2. **`src/App.tsx:360`**：
   - **根因**：监听 `[gameState]` 的 `useEffect` 在检测到 `gameState.screen === 'gameover'` 时同步调用 `setEloDeltaSummary(...)`。
   - **修复**：将战局结算提取为事件/状态跃迁辅助函数（或在 `useEffect` 中仅通过 `const tid = globalThis.setTimeout(() => { ...setEloDeltaSummary(...); setAccountProfile(...); }, 0); return () => globalThis.clearTimeout(tid);` 异步派发结算快照并由 `recordedGameOverRef` 幂等保护），彻底消除 effect 主体内的同步 `setState`。
3. **`src/App.tsx:516`（及同 effect 内 `L520`）**：
   - **根因**：防死锁守护 `useEffect` 在检测到一方全灭或当前选中特工 `hp <= 0` 时同步调用了 `setGameState(...)`。
   - **修复**：在命中守护条件时，使用 `const tid = globalThis.setTimeout(() => { setGameState(...); }, 0); return () => globalThis.clearTimeout(tid);` 进行下一微拍自动收口，既保留 100% 零死锁安全兜底，又完全符合 React Compiler 与 `oxlint` 规范。

---

### 5.3 左移游戏与双端平台不变量校验脚本规范（`scripts/lint-game-invariants.mjs`）

`scripts/lint-game-invariants.mjs` 使用纯 Node.js（`node:fs`, `node:path`）编写，在剥离注释后对源码执行以下 **20 条硬性门禁检查**（任一失败即输出精确 `file:line` 并以 `process.exit(1)` 阻断构建）：

#### A. 游戏规则、视觉预算与历史防回归不变量（`INV-01 ~ INV-12`）
- **`INV-01`（姿态术语统一）**：扫描 `src/**/*.{ts,tsx}`，禁止出现 `▲ 进攻` 或 `进攻态`（必须统一为 **`▲ 交战`**）。
- **`INV-02`（禁止幽灵区域标记回退）**：校验 `src/data/equipment.ts`（`getZoneTokenRuleInfo`）与 `src/components/BattlefieldCanvas.tsx`，确保 `manifestation` 信标具有显式独立分支，绝不把非 `haywire_mine` 的区域标记默认兜底为 `电磁诡雷`。
- **`INV-03`（精灵立绘 100% 覆盖）**：解析 `src/types/game.ts` 中 `SpriteArchetype` 的全部联合字面量，校验每一个枚举值在 `src/assets/hdPixelSprites.ts` 的 `HD_OPERATIVE_SPRITE_URLS` 中均存在非空条目。
- **`INV-04`（禁止硬编码过期地图/阵营数量）**：扫描 `src/components/**/*.{ts,tsx}`，禁止出现静态字符串 `3 张杀戮区`、`3 张战区地图`、`6 阵营`、`7 编制`、`7 支小队`。
- **`INV-05`（战场网格防爆框与浮动交互面板）**：校验 `src/index.css` 中 `.battle-main-grid` 包含 `minmax(0, 1fr)` 与 `min-width: 0`，且交互抽屉保持绝对/固定浮动定位不推挤棋盘。
- **`INV-06`（近战弹窗禁入纯远程团策）**：校验 `src/components/CombatModals.tsx` 的 `MeleeModal` 显式排除 `ploy_univ_suppress_fire`。
- **`INV-07`（冲刺态隐藏二层攀爬选择器）**：校验 `src/App.tsx` / `src/components/BattlefieldCanvas.tsx` 在 `actionMode === 'dash'`（或 `!== 'dash'` 守卫）下隐藏 `▲ 2F` 攀爬切换器。
- **`INV-08`（兽人老大专属军备禁配屁精）**：校验 `src/data/loadouts.ts` 对老大专属装备包含非屁精（Grot）过滤守卫。
- **`INV-09`（全 9 编制解锁目录与 3 免费首发对齐）**：校验 `src/data/cosmetics.ts` 收录全部 9 个精确 `RosterVariantId`（`aod_intercession`, `sw_wolf_scouts`, `ork_kommandos`, `sw_strike_pack`, `pm_bubonic`, `admech_clade`, `tau_pathfinders`, `lotd_spectral`, `ork_nobz_mob`），且 `aod_intercession`、`sw_wolf_scouts`、`ork_kommandos` 价格严格为 `0`。
- **`INV-10`（商业化外观 100% 零数值污染）**：校验核心规则与几何判定模块 `src/engine/combat.ts`、`src/engine/geometry.ts`、`src/engine/gameLogic.ts` **绝不导入** `cosmetics` 或根据 `skinId` / `pedestalId` / `mapThemeId` / `level` 修改命中、伤害、血量、移动力或视线。
- **`INV-11`（微缩玻璃底座脚下透视红线）**：解析 `src/data/cosmetics.ts` 中所有 `PEDESTAL_STYLES` 的 `centerAlpha` 数值，强制校验每一项 **`centerAlpha <= 0.22`**，且 `BattlefieldCanvas.tsx` 仍保留 `getBaseEllipsePx(op.template.baseSize)`。
- **`INV-12`（地图主题缓存键完整性）**：校验 `src/components/BattlefieldCanvas.tsx` 的 `staticCacheKey` 包含地图主题标识（如 `mapThemeId`），防止切换地图风格化主题时漏刷新或每帧失效重绘。

#### B. Web + 微信小程序/小游戏双端平台安全门禁（`WX-01 ~ WX-08`）
- **`WX-01`（禁止裸 Storage 调用）**：扫描 `src/**/*.{ts,tsx}`（排除 `src/platform/**` 与 `src/__tests__/**`），剥离注释与字符串字面量后，禁止出现 `\b(window\.)?(localStorage|sessionStorage)\b`。
- **`WX-02`（禁止裸 WebAudio 构造）**：同上扫描范围，禁止出现 `\b(window\.)?(AudioContext|webkitAudioContext)\b`。
- **`WX-03`（禁止硬编码 `/api/` 裸 `fetch`）**：同上扫描范围，禁止出现 `fetch\(\s*['"\`]/api/`（统一经 `platform.apiClient` 调用）。
- **`WX-04`（DOM 观察器与指针捕获安全守卫）**：扫描 `src/components/**/*.{ts,tsx}`（排除 `src/platform/**`），禁止未守卫直接调用 `new ResizeObserver(` 或 `.setPointerCapture(`（必须委托 `platform.viewport`）。
- **`WX-05`（CSS `100dvh` 渐进回退与胶囊安全区避让）**：扫描 `src/**/*.css`，校验每一处 `(height|min-height):\s*100dvh` 的紧邻前一行必须声明对应的 `100vh` 回退；且 `.topbar-right-btns` 与顶栏账户条包含 `--kt-capsule-pad-right` 引用。
- **`WX-06`（渲染层离屏画布统一工厂）**：扫描 `src/renderer/**` 与 `src/components/BattlefieldCanvas.tsx`，校验离屏画布创建通过安全工厂函数封装而非散落裸 `document.createElement('canvas')`。
- **`WX-07`（微信小程序壳包体红线）**：递归统计 `wechat-miniprogram/` 目录总字节数，强制校验 **`totalBytes <= 1,900,000`（1.9 MB，目标 `< 120 KB`）**，且校验 `wechat-miniprogram/app.json` 与 `project.config.json` 为合法 JSON。
- **`WX-08`（纯规则与数据层零 DOM/WX 耦合）**：扫描 `src/engine/{combat,geometry,gameLogic,llmAi,sfx}.ts` 与 `src/data/*.ts`，剥离注释后禁止直接出现 `\b(window|document|navigator|wx)\.` 或裸 `fetch(`，确保规则与经济核心在 Node / Vitest / Web / 微信小程序 / 微信小游戏五种运行时下 100% 纯净可移植。
