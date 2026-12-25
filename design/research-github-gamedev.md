# GitHub 开源游戏开发参考仓库调研与零膨胀技术复用报告

> **目标项目**：`Kill Team: Chibi Ops`（《杀戮小队：战棋对弈》），`/home/antigravity/Cirsever/kill-team-pixel`  
> **参考仓库根目录**：`/home/antigravity/reference-repos/gamedev/`（置于主仓库外部，避免嵌套 `.git` 污染工作区）  
> **约束基线**：React 19 + TypeScript + Vite + 3× Retina HTML5 Canvas，同时维护 Preact IIFE 单文件产物（`release/kill-team-pixel-standalone.html`，当前约 `1.7 MB`）及微信小游戏/小程序双端 `< 4 MB` 主包预算；严守 `design/game-brief.md` 的硬核 KT3E 规则保真与现有 48 条 Vitest 规则测试全绿。

---

## 一、已下载参考仓库总览与许可证审计

本次通过 `gh search repos` 与 `git clone --depth 1` 共拉取 **6 个高价值 MIT 许可开源仓库**（全部商用友好、无 GPL/AGPL 传染风险，可直接借鉴架构模式或抽取百行级零依赖微模块）：

| # | 仓库 (`owner/repo`) | 许可证 | 本地路径 | 核心能力定位 |
|---|---|---|---|---|
| 1 | `boardgameio/boardgame.io` | **MIT** | `/home/antigravity/reference-repos/gamedev/boardgame.io` | 回合制战棋状态机（Phase/Stage/TurnOrder）、Alea 确定性 PRNG、MCTS AI 搜索与调试面板 |
| 2 | `KilledByAPixel/LittleJS` | **MIT** | `/home/antigravity/reference-repos/gamedev/LittleJS` | 零依赖 Canvas2D/WebGL 粒子发射器、`Color` HSLA 与像素级离屏染色缓存（`tintImageData`）、调试断言 |
| 3 | `KilledByAPixel/ZzFX` | **MIT** | `/home/antigravity/reference-repos/gamedev/ZzFX` | 150 行零依赖程序化 WebAudio 音效合成器（双二阶滤波、BitCrush、音高跳变/滑音、包络） |
| 4 | `keithclark/ZzFXM` | **MIT** | `/home/antigravity/reference-repos/gamedev/ZzFXM` | 129 行基于 ZzFX 的立体声多轨音序音乐生成器（无需 MP3/OGG 二进制资源） |
| 5 | `Donchitos/Claude-Code-Game-Studios` | **MIT** | `/home/antigravity/reference-repos/gamedev/Claude-Code-Game-Studios` | 游戏工作室级 HUD 视觉预算/信息分层规范、测试标准与 `one-shot-driver.js` 无头浏览器自动化 QA 引擎 |
| 6 | `htdt/godogen` | **MIT** | `/home/antigravity/reference-repos/gamedev/godogen` | HTML5/Canvas 游戏防静默失败清单（存档版本化、URL `?seed=N`、手势恢复音频、后台挂起计时校正） |

> **许可证合规说明**：上述 6 个仓库的根目录 `LICENSE` / `LICENSE.md` 均已逐一核验为标准 **MIT License**。若直接复用其中任意微型工具函数（如 `Alea` PRNG、`ZzFXMicro` 核心波形循环或 `tintImageData`），只需在对应文件头部保留原作者版权与 MIT 声明即可，无需引入任何 npm 运行时依赖。

---

## 二、核心能力拆解与源码级复用蓝图

### 模块 A：精简移动/小游戏向战术 UX（1 屏 Hub、渐进式信息披露、经济驱动）

#### 1. 源码依据与借鉴点
- **HUD 信息架构与视觉预算（Visual Budget）**：  
  在 `Claude-Code-Game-Studios/.claude/skills/ux-design/references/sections-hud.md`（L33–L128）中，HUD 设计强制遵循「先信息分类，后布局分区」：
  - 将全部界面元素分为 **Must Show（常驻核心决策）**、**Contextual（仅交战/施法上下文出现）**、**On Demand（按需弹窗/悬浮抽屉）**、**Hidden（通过画布粒子或音效传达，不上文字）**。
  - 明确设定 **Visual Budget（视觉预算上限）** 与降级顺序（`MUST KEEP` → `SHOULD KEEP` → `CAN HIDE`），防止移动端/缩放态 HUD 遮挡战场主视区。
  - 通知/横幅必须定义 **Queue Behavior（排队与打断策略）**：哪些瞬态提示在交战中暂存、哪些高优提示立即覆盖（直接对应 `design/game-brief.md` 中“避免过期 `aiBanner` 残留”的痛点）。
- **UI 状态单一数据源与确定性阶段路由**：  
  `Claude-Code-Game-Studios/.claude/rules/ui-code.md`（L8–L18）规定：UI 绝不直接持有或修改游戏状态，仅渲染纯状态并通过命令/事件驱动。  
  `boardgame.io/src/core/turn-order.ts`（L129–L260）的 `Stage` 与 `activePlayers` 模型展示了一种极简的状态机收敛方式：把“部署 → 策略计谋 → 交战激活 → 反击窗口（Counteract） → 计分”封装为有限阶段标签，前端指挥台只需根据当前 `stage` 暴露 1–3 个“当前唯一合法交互组”，其余低频信息折叠进 `On Demand` 抽屉。
- **HTML5 零框架与防静默失效体验**：  
  `godogen/skills/engine-guide/html.md`（L18–L26）总结了 Web/小游戏最易被忽视的 6 个体验陷阱：
  1. **每次操作自动存档并带版本号**：版本不匹配直接丢弃旧存档，避免数据结构升级后 `JSON.parse` 崩溃导致白屏；支持 `?new` 清档与 `?seed=N` 固定随机种子。
  2. **后台切页时 `rAF` 暂停**：不能靠 tick 计数驱动棋钟或长动画，必须基于**墙钟差值（wall-clock delta）**。
  3. **首次手势恢复 `AudioContext`**：在首次点击/触摸时统一 `resume()`，防止静音失败。

#### 2. 对 `Kill Team: Chibi Ops` 的具体改造方案
针对当前 `src/components/SetupScreen.tsx`（3,246 行）与 `src/App.tsx`（5,029 行）信息密度偏高、备战流程偏重桌游向的现状，可采用 **皇室战争 / 国际象棋移动端 1 屏 Hub + 渐进式披露** 方案：

1. **大厅 1 屏 Hub（替代冗长备战表单）**：
   - 将 `SetupScreen.tsx` 的默认入口收敛为「**单屏指挥中枢（1-Screen Hub）**」：顶部为 **段位/Kyu-Dan 徽章 + 补给箱/每日战术悬赏条**（接入 `src/data/matchmaking.ts` 的 `CommanderProfile`，新增 `credits` / `dailyQuest` / `unlockedCosmetics` 轻量字段，持久化加上 `schemaVersion: 2` 防旧档报错）；中部为 **当前出战小队 3× 缩略站牌预览 + 快速切换**；底部仅 3 个主按钮：**`⚔️ 排位对弈`**、**`🧩 残局闯关 (3)`**、**`👥 好友房/同屏`**。
   - **默认即开战（1-Click Play）**：每个阵营预设 1 套“竞技推荐配置（武器 + 4 EP 装备）”，老手仍可点右上角 `⚙️ 深度整备` 展开细粒度军表自定义（Progressive Disclosure），新手无需面对 7 个步骤或大段表单即可 3 秒开局。
2. **微经济与轻任务循环（零服务器依赖）**：
   - 在 `src/data/matchmaking.ts` 的 `CommanderProfile` 上扩展 **3 槽位战术补给箱（Supply Caches）** 与 **每日 3 条轻量战术悬赏**（如“使用冲刺 Dash 夺取中立目标点 2 次”“高台俯射命中掩体目标 1 次”）。对局结束触发开箱/悬赏结算，奖励**军徽币（Requisition）**用于解锁程序化外观涂装，**严格不卖数值**，彻底保留 KT3E 竞技公平性。
3. **战中 HUD 四层收口（对齐 `sections-hud.md` 视觉预算）**：
   - **Must Show**：顶部压缩单行状态栏（TP/CP/VP + 双色 3 段式棋钟 `MatchClockPill`）+ 底部“当前激活干员卡”与 3–4 个大尺寸触控按钮（`移动` / `💨 冲刺` / `攻击` / `结束激活`）。
   - **Contextual**：`▲ 2F(+1.5")` 爬高切换仅在非 `dash` 且邻近可攀爬建筑时浮现；`Counteract` 与 `Firefight Ploy` 仅在合法窗口期以浮层胶囊弹出。
   - **On Demand**：`⚙️ 交互` 悬浮气泡、战术计谋图鉴、军备手册（不挤压 `.battle-main-grid` 中心画布宽度）。

---

### 模块 B：程序化外观皮肤与战斗/天气 VFX（零二进制膨胀）

#### 1. 源码依据与借鉴点
当前我们的 `release/kill-team-pixel-standalone.html` 约 `1.7 MB`，而微信小游戏主包硬限制为 `4 MB`。若引入 PNG 换皮贴图或 MP3 音效包，体积会迅速失控。所调研仓库提供了 **完全程序化、0 外部资源** 的全套方案：

1. **像素级离屏染色缓存与多色板换皮（`LittleJS/src/engineDraw.js` & `engineMath.js`）**：
   - `LittleJS/src/engineDraw.js`（L2169–L2262）的 `tintImageData(data, color, additiveColor)` 与 `bakeTintedImage` 展示了高效换皮技巧：**仅在皮肤/Tint 首次出现时，利用离屏 `workReadCanvas` 对 `ImageData` 进行一次线性通道乘法 + 可选高光加法（Additive Highlight）烘焙，结果按 key 缓存**，每帧渲染仍走原生 `ctx.drawImage(cachedCanvas, ...)`，运行时零像素遍历开销！
   - `LittleJS/src/engineMath.js`（L1183–L1232）的 `Color.setHSLA` / `Color.HSLA()` 支持 0–1 归一化色相轮转与明度调节，可仅凭一段 40 行的色相/饱和度偏移工具函数，把同一张 `HD_OPERATIVE_SPRITE_URLS` 或程序化像素骨架直接派生出“暗夜涂装 / 霜狼冰蓝 / 黄金禁卫 / 战损红铜”等数十套皮肤。
2. **零依赖 2D 粒子发射器架构（`LittleJS/src/engineParticles.js`）**：
   - `LittleJS/src/engineParticles.js`（L50–L237, L678–L746）将粒子简化为极轻量的数组对象，核心仅需：`colorStartA/B → colorEndA/B` 线性插值、`sizeStart → sizeEnd`、`fadeRate`（入场淡入 + 退场淡出双段包络）、`damping`、`gravity`、`trailScale`（按速度矢量拉伸成弹道火花/雪丝轨迹）与 `additive`（`ctx.globalCompositeOperation = 'lighter'` 叠加发光）。
   - 当前 `src/components/BattlefieldCanvas.tsx`（L2552–L2591）仅用简单直线/单圆绘制 `beam` / `explosion` / `slash`，且 `storm` 区域（L1453–L1465）仅用静态公式画 10 个固定雪点；引入精简版 `ParticlePool`（固定容量环形缓冲，例如上限 180 粒子、复用对象避免 GC 抖动），即可支持爆矢火星飞溅、等离子电弧尾迹、近战劈砍残影、全图战区天气（`Volkus` 灰烬火星 / `Gallowdark` 幽绿孢子雾 / `Bheta-Decima` 咸雾细雨）。
3. **150 行程序化音效与 129 行纯代码战歌（`ZzFX/ZzFXMicro.js` & `ZzFXM/zzfxm.js`）**：
   - 对比我们现有的 `src/engine/sfx.ts`（179 行，仅单振荡器线性/指数扫频），`ZzFXMicro.js`（L17–L149）仅用一个 **21 元数字参数数组** 就能生成带有 **ADSR 包络、5 种波形（含方波占空比/噪声）、双二阶低通/高通滤波器（`filter`）、BitCrush 像素失真、颤音（`tremolo`）、延迟回声（`delay`）** 的高质量音效！
   - 更进一步，`ZzFXM/zzfxm.js`（L33–L128）利用 `zzfxG` 样本缓存 + 立体声 Pattern 序列，用不到 1 KB 的 JS 数据即可在 WebAudio 中合成一整段复古战棋氛围循环曲（如备战/交战/读秒加速三段动态 BGM），**音频资源体积增量几乎为 0 KB**。

#### 2. 对 `Kill Team: Chibi Ops` 的具体改造方案
1. **程序化战棋皮肤系统（3 层可组合、全零贴图）**：
   - **底座光环皮肤（Pedestal Rim）**：在 `BattlefieldCanvas.tsx` 绘制玻璃底座（`0.14` center alpha）时，按装备的皮肤主题绘制双环外缘（如「帝皇鎏金切面」「芬里斯符文冰环」「机械教齿轮刻度」「战损焦痕」），并保留 `脚下区域透视条` 永不遮挡地面。
   - **立绘多色板烘焙（Palette Swap Bake）**：扩展 `src/renderer/pixelSprites.ts` 中的 `boardSpriteCache` key，从 `${tmpl.templateId}_...` 升级为 `${tmpl.templateId}_${skinId}_...`。参考 `LittleJS` 的 `tintImageData` 模式，在首次缓存时对非纯黑描边像素（`luminance > 0.12`）应用 HSL 色相/主色映射或局部肩甲高光染色（`additiveColor`），实现 **0 运行时性能损耗、0 PNG 增量** 的阵营/老兵涂装系统。
   - **击中/光环/战区天气粒子池（`src/renderer/particleVfx.ts`）**：利用 `BattlefieldCanvas.tsx`（L2622–L2639）已有的 **Smart Frame Pacing（`needsFastRaf`）** 机制——有活跃粒子时自动升频到 60fps，粒子消亡后自动降回 10fps/静止，兼顾省电与打击感。
2. **升级 `src/engine/sfx.ts` 为 ZzFX 微型合成内核**：
   - 保留现有 `PixelSoundEngine` 公共方法名（`playClick`, `playDiceClatter`, `playCritChime`, `playMove`, `playShoot`, `playSlash` 等），内部内核替换为精简版 TypeScript `zzfxPlay(params: ZzfxParams)`，并新增 **武器/皮肤差异化音效预设表**（爆矢枪低频重击 + BitCrush、等离子高频滤波扫频、近战链锯震颤、暴击金属和弦、棋钟最后 10s 读秒滴答）。
   - 同时引入 `LittleJS/src/engineAudio.js`（L21–L147）的双重防御：构造 `AudioContext` 时 `try/catch` 兜底 headless/无音频环境；监听 `visibilitychange` 与 `blur/focus` 在切后台时自动挂起并在切回时恢复，防止音频堆积爆音。

---

### 模块 C：自动化左移游戏 QA、确定性状态测试与不变式校验

#### 1. 源码依据与借鉴点
目前我们已有 5 个 Vitest 规则测试文件（`src/__tests__/*.test.ts`），但缺少 **端到端画布交互/视觉/音频回归门禁**。调研仓库给出了极强的“左移 QA（Shift-Left QA）”范式：

1. **确定性 PRNG 与状态快照/回放（`boardgame.io`）**：
   - 当前 `src/engine/combat.ts`（L18–L20）的 `rollD6()` 直接调用 `Math.random()`，导致同一局对战无法复现（Replay）也难以针对特定骰运做确定性回归。
   - `boardgame.io/src/plugins/random/random.alea.ts`（L36–L109）的 `Alea` 实现仅 110 行，不仅可传入字符串/数字种子，还暴露 `prng.state()` / 恢复接口，可把 PRNG 内部状态（`c, s0, s1, s2`）直接序列化进 `GameState`！配合 `boardgame.io/src/core/reducer.ts`（L71–L159）的不可变 Action + `_undo` / `deltalog` 模式，**每一步指令（Move/Shoot/Fight/Ploy）都可被确定性重放**，MCTS 或启发式 AI（参考 `boardgame.io/src/ai/mcts-bot.ts`）也能在不污染真实状态的前提下做深搜。
2. **Playwright / 无头浏览器注入式画布质量门禁（`Claude-Code-Game-Studios/.claude/scripts/one-shot-driver.js`）**：
   这是本次调研发现的最具工程落地价值的脚本（734 行纯 JS，MIT 许可），其核心技巧完全可移植为我们的 Playwright QA harness：
   - **时钟与随机数劫持**（L50–L102）：通过 `Date.now`、`performance.now` 和 `Mulberry32` 劫持，使 UI 动画、棋钟和随机骰子在自动化测试中 100% 可复现。
   - **OfflineAudioContext 静音/爆音审计**（L112–L187）：无需人耳监听，直接把运行期调度的 WebAudio 渲染到离线缓冲区，输出 `peak dBFS`、`clipped samples`（削波数）、`silent %` 与发声次数，自动捕捉“忘了 resume AudioContext 导致全程静音”或“爆音削波”。
   - **Canvas 文字可读性与越界自动巡检**（L216–L384）：通过 Hook `CanvasRenderingContext2D.prototype.fillText / strokeText`，在渲染帧期间截取文字包围盒下方像素的中位亮度，**自动计算 Canvas 内部文字与背景的 WCAG 对比度（Contrast Ratio）**、检测等宽数字对齐度（`tabular` vs `proportional`）及文字是否被裁剪出视口（`inside` / `outside`）！
   - **状态健康度自动巡检（Invariant Walk）**（L538–L547, L686–L700）：每次步进后递归扫描 `GameState` 是否出现 `NaN` / `Infinity`（`nonfinite`）；若连续 10 秒向画布发送输入但截图哈希无变化，立即报警 `stuck`（卡死/死锁）。
   - **帧预算监控（Frametime Gate）**（L691–L695, L713）：统计渲染耗时超过 `16.7ms`（60fps 线）和 `50ms` 的次数，防止粒子或 3× 缩放回归拖垮低端设备。
3. **回归测试铁律（`Claude-Code-Game-Studios/.claude/rules/test-standards.md` & `soak-test/SKILL.md`）**：
   - 规定「未曾亲眼见证其失败的回归测试不算门禁（A gate you have not watched fail is not a gate）」：修每个 Bug（如 `design/game-brief.md` 提到的 `aiBanner` 残留、`电磁诡雷` 误标、120% 缩放错位）前，先写能稳定复现失败的测试。
   - 针对游戏场景切换/多局连打的内存泄漏，参考 `soak-test` 的 **相对增长基线法**：在自动化多局循环中监控 `boardSpriteCache` / `zoneRadialCache` / 粒子池与 DOM 节点数，防止长时游玩后内存单调上涨。

---

## 三、针对《杀戮小队：战棋对弈》的零膨胀落地路线图

| 优先级 | 改造模块 | 借鉴来源仓库 | 拟改/新增本地文件（仅作规划参考） | 包体影响 |
|---|---|---|---|---|
| **P0** | **确定性 Seeded PRNG + 离线回放钩子** | `boardgame.io` (`random.alea.ts`) / `godogen` (`html.md`) | `src/engine/prng.ts`、`src/engine/combat.ts` (`rollD6`) | `+1.5 KB` |
| **P0** | **Playwright + Canvas 不变式门禁脚本**（WCAG 对比度、`NaN` 扫描、`120%` 缩放越界、`aiBanner` 残留检测） | `Claude-Code-Game-Studios` (`one-shot-driver.js`) | `scripts/qa-canvas-audit.mjs`（仅 devDependencies，不进产物） | `0 KB` |
| **P1** | **ZzFX 音效引擎升级 + 后台挂起防护** | `ZzFX` (`ZzFXMicro.js`) / `LittleJS` (`engineAudio.js`) | `src/engine/sfx.ts` | `+1.8 KB` |
| **P1** | **轻量粒子池 VFX + 离屏多色板皮肤烘焙** | `LittleJS` (`engineParticles.js`, `engineDraw.js`, `engineMath.js`) | `src/renderer/particleVfx.ts`、`src/renderer/pixelSprites.ts`、`src/components/BattlefieldCanvas.tsx` | `+3.5 KB` |
| **P2** | **1 屏 Hub + 补给箱/每日悬赏微经济 + 4 层 HUD 视觉预算收口** | `Claude-Code-Game-Studios` (`sections-hud.md`) / `godogen` (`html.md`) | `src/data/matchmaking.ts`、`src/components/SetupScreen.tsx`、`src/App.tsx` | `+4 KB` |

> **总包体评估**：上述全部运行时增强合计源码增量仅约 **10–12 KB**（压缩后 `< 4 KB`），对 `release/kill-team-pixel-standalone.html`（当前 ~1.7 MB）几乎无感，完全满足独立站快速加载及微信小程序/小游戏 `< 4 MB` 主包红线。

---

## 四、可立即执行的参考索引（本地已下载源码）

- **回合制状态机与日志/撤销**：`/home/antigravity/reference-repos/gamedev/boardgame.io/src/core/reducer.ts`、`/home/antigravity/reference-repos/gamedev/boardgame.io/src/core/turn-order.ts`
- **确定性可序列化 PRNG**：`/home/antigravity/reference-repos/gamedev/boardgame.io/src/plugins/random/random.alea.ts`
- **MCTS AI 枚举框架**：`/home/antigravity/reference-repos/gamedev/boardgame.io/src/ai/mcts-bot.ts`
- **Canvas2D 粒子系统与尾迹**：`/home/antigravity/reference-repos/gamedev/LittleJS/src/engineParticles.js`
- **像素染色烘焙与 HSL 色轮**：`/home/antigravity/reference-repos/gamedev/LittleJS/src/engineDraw.js`（L2169–L2262）、`/home/antigravity/reference-repos/gamedev/LittleJS/src/engineMath.js`（L1183–L1310）
- **WebAudio 前后台安全与 ZzFX/ZzFXM 合成**：`/home/antigravity/reference-repos/gamedev/LittleJS/src/engineAudio.js`、`/home/antigravity/reference-repos/gamedev/ZzFX/ZzFXMicro.js`、`/home/antigravity/reference-repos/gamedev/ZzFXM/zzfxm.js`
- **Playwright 画布对比度/音频/卡死/NaN 巡检器**：`/home/antigravity/reference-repos/gamedev/Claude-Code-Game-Studios/.claude/scripts/one-shot-driver.js`
- **HUD 信息分级与视觉预算模板**：`/home/antigravity/reference-repos/gamedev/Claude-Code-Game-Studios/.claude/skills/ux-design/references/sections-hud.md`
- **HTML5 游戏防静默失败清单**：`/home/antigravity/reference-repos/gamedev/godogen/skills/engine-guide/html.md`
