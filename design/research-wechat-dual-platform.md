# 《杀戮小队：战棋对弈》微信小程序 / 微信小游戏双端架构调研与工程方案

> **调研范围**：`/home/antigravity/reference-repos/wechat/` 下实测下载的 5 个 GitHub 公开仓库 + `/home/antigravity/Cirsever/kill-team-pixel/` 现行代码基线  
> **目标产物**：Web 浏览器（`dist/` 与 `release/kill-team-pixel-standalone.html`）+ 微信生态（`wechat-miniprogram/`）同源双端可持续架构规范、统一 `src/platform/` SDK 蓝图、以及 Shift-Left Lint Gate 平台安全规则清单。

---

## 一、已下载 GitHub 参考仓库清单与核心源码解析

以下仓库均已通过 `git clone --depth 1` 下载至 `/home/antigravity/reference-repos/wechat/` 并完成源码级审阅：

| 仓库 | 许可证 | Stars | 本地路径 | 核心参考价值 |
| :--- | :--- | :---: | :--- | :--- |
| `finscn/weapp-adapter` | MIT | 439 | `/home/antigravity/reference-repos/wechat/weapp-adapter` | ES6 版微信小游戏 BOM/DOM/Canvas/Audio/LocalStorage/WebSocket/XHR 适配器源码，暴露标准 W3C API 与微信底层差异的真实边界 |
| `wechat-miniprogram/miniprogram-game-quickstart` | MIT | 13 | `/home/antigravity/reference-repos/wechat/miniprogram-game-quickstart` | 微信官方小游戏最小可运行工程模板（`game.js` / `game.json` / `weapp-adapter` 注入 / 音效与主循环管理） |
| `wechat-miniprogram/miniprogram-demo` | MIT | 7280 | `/home/antigravity/reference-repos/wechat/miniprogram-demo` | 微信官方小程序全能力示例：`<web-view>`、`wx.login`、`wx.connectSocket`、`wx.getMenuButtonBoundingClientRect()`、Canvas 2D 与分包配置 |
| `wechat-miniprogram/api-typings` | MIT | 808 | `/home/antigravity/reference-repos/wechat/api-typings` | 微信官方最新 TypeScript API 类型定义（含 `WebAudioContext`、`web-view` `bindmessage` 触发时机约束、`getWindowInfo`、`MenuButtonBoundingClientRect`） |
| `Tencent/kbone` | BSD-3-Clause / MIT | 4915 | `/home/antigravity/reference-repos/wechat/kbone` | 腾讯官方 Web 与微信小程序同构运行时，展示 React 多页配置、Canvas 异步准备（`$$prepare`）与 `Storage`/`XHR` 模拟边界 |

### 1.1 关键源码机制摘录（附本地文件路径）

1. **`weapp-adapter` 注入与兼容边界**：
   - 入口注入逻辑位于 `/home/antigravity/reference-repos/wechat/weapp-adapter/src/index.js`（L8–60）：在非 DevTools 环境下将 `_window` 挂载到 `GameGlobal`，在 DevTools 下通过 `Object.defineProperty` 合并到 `window`。
   - **主屏 Canvas 局限**：`/home/antigravity/reference-repos/wechat/weapp-adapter/src/Canvas.js`（L9–47）与 `src/document.js`（L33–46）中，首次 `new Canvas()` 创建主屏 Canvas，后续 `document.createElement('canvas')` 会创建独立离屏画布，但 `document.createElement('div')` 仅返回空壳 `HTMLElement`（无 CSS 布局与排版引擎）。
   - **`localStorage` 返回值差异**：`/home/antigravity/reference-repos/wechat/weapp-adapter/src/localStorage.js`（L13–16）显式将 `wx.getStorageSync(key) === ""` 转换为 `null`，以对齐 Web `localStorage.getItem` 语义；若业务直接调用 `wx.getStorageSync`，未找到 Key 时返回的是 `""` 而非 `null`（参见 `/home/antigravity/reference-repos/wechat/miniprogram-demo/miniprogram/packageAPI/pages/storage/storage/storage.js` L42–44）。
   - **音频差异**：`/home/antigravity/reference-repos/wechat/weapp-adapter/src/Audio.js`（L16–190）基于 `wx.createInnerAudioContext()` 仅模拟 `<audio>` 文件播放，**未实现 `AudioContext` / `OscillatorNode` / `GainNode` 过程式合成器**。
   - **触控事件转换**：`/home/antigravity/reference-repos/wechat/weapp-adapter/src/EventIniter/TouchEvent.js`（L31–34）与 `PointerEvent.js`（L90–180）将 `wx.onTouchStart/Move/End/Cancel` 转为合成事件派发到 `document`，但不支持 DOM `Element.setPointerCapture` 与 `ResizeObserver`。
   - **网络与 WebSocket**：`/home/antigravity/reference-repos/wechat/weapp-adapter/src/XMLHttpRequest.js`（L164–188）将相对路径转交 `wx.getFileSystemManager().readFile`，将 `http/https` 请求转交 `wx.request`；`src/WebSocket.js`（L24–80）封装 `wx.connectSocket` 为标准 `WebSocket` 接口。

2. **官方小游戏入口与基础配置**：
   - `/home/antigravity/reference-repos/wechat/miniprogram-game-quickstart/game.js`（L1–6）：必须在首行导入 `weapp-adapter` 再启动主循环。
   - `/home/antigravity/reference-repos/wechat/miniprogram-game-quickstart/game.json`（L1–3）：通过 `deviceOrientation` 锁定横屏或竖屏（战棋棋盘推荐支持自适应或锁定横/竖屏一致性配置）。

3. **官方小程序原生能力与 `<web-view>` 关键约束**：
   - **胶囊安全区计算**：`/home/antigravity/reference-repos/wechat/miniprogram-demo/miniprogram/components/navigation-bar/index.js`（L42–50）及 `/home/antigravity/reference-repos/wechat/miniprogram-demo/miniprogram/util/util.js`（L122–137）使用 `wx.getMenuButtonBoundingClientRect()` 获取右上角胶囊坐标，计算右侧避让宽度 `windowWidth - rect.left` 与状态栏顶部基准 `rect.top`，并通过 `screenHeight - safeArea.bottom` 获取底部安全区高度。
   - **WebView `postMessage` 时机限制（极关键）**：`/home/antigravity/reference-repos/wechat/api-typings/types/wx/lib.wx.event.d.ts`（L1409–1414）明确标注：
     > *网页向小程序 `postMessage` 时，会在特定时机（**小程序后退、组件销毁、分享**）触发并收到消息。`e.detail = { data }`*
     这意味着 **`wx.miniProgram.postMessage` 不能作为实时双向 RPC 通道**，必须采用「URL Token 握手 + 直连 HTTPS/WSS 后端 + `postMessage` 仅用于分享/退出留存」架构。
   - **Canvas 2D 与 WebAudioContext**：`/home/antigravity/reference-repos/wechat/miniprogram-demo/miniprogram/packageComponent/pages/canvas/canvas-2d/canvas-2d.js`（L37–77）演示了同层 Canvas 2D 节点查询、DPR 缩放与 `canvas.createImage()`；`/home/antigravity/reference-repos/wechat/api-typings/types/wx/lib.wx.api.d.ts`（L14873–15117）定义了小程序内原生 `wx.createWebAudioContext()`，可用于过程式音效适配。
   - **登录、WebSocket 与分享**：参见 `/home/antigravity/reference-repos/wechat/miniprogram-demo/miniprogram/packageAPI/pages/api/login/login.js`、`network/web-socket/web-socket.js`（`wx.connectSocket`）与 `api/share/share.js`（`onShareAppMessage`）。

4. **`kbone` DOM/BOM 同构经验与限制**：
   - `/home/antigravity/reference-repos/wechat/kbone/packages/miniprogram-render/src/node/element/canvas.js`（L61–74、L132–138）：小程序中 Canvas 必须异步执行 `$$prepare()` 获取 `nodesRef.node` 后才可调用 `getContext('2d')`，直接同步 `canvasRef.current.getContext('2d')` 会返回空。
   - `/home/antigravity/reference-repos/wechat/kbone/packages/miniprogram-render/src/bom/storage.js`（L116–164）：在模拟 `localStorage` 时需要同步调用 `wx.getStorageSync/setStorageSync` 并维护 `keys`。

---

## 二、当前项目基线盘点与包体预算校验

对 `/home/antigravity/Cirsever/kill-team-pixel` 现行产物的实测数据如下：

- **技术栈**：React `19.3.1` + Preact `11.2.0`（用于单文件打包别名）+ Vite `8.4.0` + TypeScript `~7.0.2` + `oxlint 1.94.0`（`package.json`）。
- **现行构建产物实测体积**：
  - `dist/` 总计 **1.9 MB**（其中 `dist/assets/index-Ct21tXUK.js` **1.8 MB**，`dist/assets/index-Cqwp4PAv.css` **92 KB**，`index.html` 728 B，`favicon.svg` 9.3 KB，`icons.svg` 5.0 KB）。
  - `release/kill-team-pixel-standalone.html`（`scripts/bundle-single.mjs` 产出的 Preact IIFE 单页包）：未压缩 **1.7 MB**（1,720,153 B），`gzip` 后 **940 KB**（962,439 B）。
  - **体积核心构成**：`src/assets/hdPixelSprites.ts` 占 **972 KB**（内嵌 Base64 Q 版高清立绘）；其余为 `App.tsx`（187 KB）、`SetupScreen.tsx`（131 KB）、`index.css`（122 KB）、`BattlefieldCanvas.tsx`（104 KB）及 `src/data/*`（约 288 KB）。
- **微信平台包体硬约束对比**：
  - **微信小程序（Mini-Program）**：**主包 / 单个分包严格上限 2 MB**（总分包上限 20 MB）。由于 `dist/` 已经达到 **1.9 MB**（若含 React/kbone 运行时或未来新增皮肤/音效/商城页面，将直接突破 2 MB 红线），直接将整套 SPA 编译为小程序原生 WXML 主包风险极高。
  - **微信小游戏（Mini-Game）**：**主包上限 4 MB**（总分包上限 20 MB）。现行逻辑 + 972 KB 资源完全可控制在 2.2 MB 以内，但小游戏环境**无 DOM/CSS 引擎**，无法直接运行 `App.tsx` / `SetupScreen.tsx` / `index.css` 的庞大 HTML/CSS UI。

---

## 三、双端架构方案对比与推荐选型

针对 **React 19 / Preact + 122 KB CSS UI + 3x Retina HTML5 Canvas + 零外部资产依赖** 的项目特征，对比三种主流微信架构路线：

| 维度 | 方案 A：微信小程序 `<web-view>` 原生壳 + H5/Preact 同源包（**主力推荐**） | 方案 B：微信小游戏 `game.js` + `weapp-adapter` 混合适配器（**个人主体 / 小游戏赛道备选**） | 方案 C：`Tencent/kbone` DOM/BOM 同构编译（**不推荐主力采用**） |
| :--- | :--- | :--- | :--- |
| **UI 与 Canvas 复用率** | **100% 零重写复用**（完整保留 `App.tsx`、`SetupScreen.tsx`、`BattlefieldCanvas.tsx` 与 `index.css`） | 仅引擎与数据层（`src/engine/`、`src/data/`、`src/renderer/`）100% 复用；DOM HUD 与弹窗需改为 Canvas UI | 理论上复用 React，但 `useBoardViewport`、`100dvh`、复杂网格弹窗在 WXML `setData` 下易卡顿或样式失真 |
| **主包体积校验** | **`wechat-miniprogram/` 主包 < 120 KB**（远低于 **2 MB** 红线）；H5 资源部署 CDN/Cloudflare 并支持强缓存 | 约 **2.0–2.3 MB**（需将 `hdPixelSprites.ts` 拆入分包或 PNG，低于小游戏 **4 MB** 主包上限） | `dist/` 1.9 MB + `kbone` 运行时 ~250 KB > **2 MB**，直接超标，必须激进拆包 |
| **主体资质要求** | **需企业 / 非个人主体**（个人主体微信小程序后台无法配置 `<web-view>` 业务域名） | 个人主体可发布微信小游戏，无需配置 `<web-view>` 业务域名 | 个人/企业均可，但受限于 2 MB 主包与审核规范 |
| **WebAudio 过程音效** | iOS/Android WKWebView/XWeb 原生支持 `AudioContext`（需首触解锁） | 无浏览器 `AudioContext`，需桥接 `wx.createWebAudioContext()` 或预生成 WAV/MP3 + `wx.createInnerAudioContext()` | 无内置 `AudioContext`，需显式桥接 `wx.createWebAudioContext()` |
| **微信登录与分享** | 原生壳 `wx.login()` 换取短时签名 Ticket 通过 URL 注入 H5；`postMessage` 联动 `onShareAppMessage` | 原生直接调用 `wx.login()` 与 `wx.onShareAppMessage()` | 通过 `window.$$miniprogram` 或全局变量透传 |
| **多端维护成本** | **最低**：一套 Vite 构建同时输出 Web `dist/`、离线 `standalone.html` 与小程序 `<web-view>` 目标站 | 中高：需维护一套 Canvas UI 层或小游戏入口 `game.js` | 高：需维护 Webpack + `kbone` 定制构建与大量 CSS 降级补丁 |

### 3.1 结论与双轨演进策略

1. **生产主线（方案 A）**：若拥有企业/个体工商户主体，立即采用 **`wechat-miniprogram/` 原生壳 + `<web-view>` + `src/platform/` 统一 SDK**。主体包 `< 120 KB`，100% 保留桌面与移动 Web 体验，上线周期最短、回归风险最低。
2. **个人主体 / 小游戏独立赛道兜底（方案 B）**：由于我们后续会将核心逻辑、数据与平台适配严格隔离（`src/engine/`、`src/data/`、`src/platform/`），若需要发布为纯**微信小游戏**（或个人主体账号上线），只需额外增加 `wechat-minigame/` 壳工程，复用 `weapp-adapter` + `src/engine/` + `src/platform/`，并将 `hdPixelSprites.ts` 迁移至小游戏分包 `subpackages/sprites/`（主包轻松控制在 `< 1.2 MB`，远低于 `4 MB` 限制）。
3. **Web 离线单页版兼容**：继续保留 `release/kill-team-pixel-standalone.html`（Preact IIFE 1.7 MB），通过 `src/platform/` 自动检测 `protocol === 'file:'` 或无后端环境，平滑降级为本地存档 + 离线 AI / 同屏双人模式。

---

## 四、推荐生产级工程结构与核心桥接设计

### 4.1 目录结构规划（不污染现有 `dist/` 与测试体系）

```text
kill-team-pixel/
├── src/
│   ├── platform/                  # 【新增】双端统一平台抽象层（所有浏览器/微信 API 唯一出口）
│   │   ├── env.ts                 # 运行时探测: 'web' | 'web-standalone' | 'wx-webview' | 'wx-minigame'
│   │   ├── auth.ts                # 身份与登录: 游客本地档案 / wx.login Ticket 交换 / 会话续期
│   │   ├── storage.ts             # 安全存储: localStorage(try/catch+内存兜底) / wx.getStorageSync / 云端档案同步
│   │   ├── network.ts             # 网络与联机: fetch / wx.request / WebSocket(wx.connectSocket) + 房间同步
│   │   ├── audio.ts               # 音效桥接: AudioContext / webkitAudioContext / wx.createWebAudioContext
│   │   ├── viewport.ts            # 安全区与胶囊避让: wx.getMenuButtonBoundingClientRect 参数注入 CSS 变量
│   │   ├── share.ts               # 分享卡片与房间直邀: URL 参数解析 ?room=1234 + wx.miniProgram.postMessage
│   │   └── index.ts               # 导出 singleton `platform`
│   ├── ...
├── wechat-miniprogram/            # 【新增】可导入微信开发者工具的轻量原生壳工程（主包 < 120 KB）
│   ├── project.config.json        # 小程序配置（关闭未校验域名仅限开发期、开启 ES6/增强编译）
│   ├── app.json                   # 页面路由、navigationStyle: "custom"、networkTimeout
│   ├── app.js                     # 全局冷启动静默 wx.login() -> code2Session 换取 wxTicket、获取胶囊矩形
│   ├── app.wxss
│   ├── utils/
│   │   ├── auth.js                # wx.login + wx.request 调用后端 /api/auth/wechat 换取 sessionToken
│   │   └── safeArea.js            # 封装 wx.getMenuButtonBoundingClientRect() & wx.getWindowInfo()
│   └── pages/
│       ├── index/                 # 主战棋容器页（承载全屏 <web-view>）
│       │   ├── index.wxml         # <web-view src="{{gameUrl}}" bindmessage="onWebViewMessage" bindload="onWebLoad" />
│       │   ├── index.js           # 拼接 ?wxTicket=...&capsuleTop=...&capsuleLeft=...&room=...；实现 onShareAppMessage
│       │   └── index.json
│       ├── auth/                  # 可选原生中转页：当 H5 内需要刷新过期 wx.login 或订阅消息授权时 wx.miniProgram.navigateTo 到此
│       │   ├── auth.wxml / auth.js / auth.json
│       └── offline-fallback/      # 网络异常兜底提示页（提供重试与返回）
└── scripts/
    └── lint-game-invariants.mjs   # 【新增】Shift-Left 平台安全与游戏不变量校验脚本
```

### 4.2 `<web-view>` 鉴权、实时通信与 `postMessage` 避坑时序

针对 `api-typings/types/wx/lib.wx.event.d.ts`（L1409）揭示的 **`postMessage` 非实时性**，采用以下工业级双通道握手设计：

```text
[小程序原生壳 pages/index]                  [后端 API / WS]                  [H5 游戏 src/platform]
         |                                        |                                    |
         |-- 1. wx.login() 获取 code ------------->|                                    |
         |<-- 2. code2Session 换取一次性 wxTicket --|                                    |
         |-- 3. 读取 getMenuButtonBoundingClientRect() & getWindowInfo()                |
         |-- 4. 拼接 URL 打开 <web-view src="https://game.../index.html                 |
         |      ?wxTicket=xxx&capTop=48&capBottom=80&capLeft=281&safeBottom=34&room=..."|
         |----------------------------------------------------------------------------->|
         |                                        |   5. H5 通过 wxTicket 换取长期 JWT    |
         |                                        |<-----------------------------------|
         |                                        |   6. 档案/金币/ELO/4位房间状态实时读写 |
         |                                        |<==================================>|
         |                                                                             |
         |   7. 用户点击"约战邀请"或战局更新时，调用 wx.miniProgram.postMessage(shareMeta)   |
         |<--- (暂存队列，待用户点右上角转发/返回时由 bindmessage 同步刷新 shareData) -------|
```

- **关键细节**：
  1. **禁止直接把 `openid` 或 `session_key` 放进 URL**：`app.js` 用 `wx.login` 的 `code` 换取后端签发的 **短时一次性 `wxTicket`（TTL 60s，用后即焚）**，H5 加载后立即用 `wxTicket` 换取 JWT 存入内存及安全存储，防止链接转发泄露身份。
  2. **分享回流直达房间**：当玩家在小程序内点击右上角转发或分享卡片时，`pages/index/index.js` 的 `onShareAppMessage()` 读取由 `bindmessage` 更新的 `latestRoomCode`（或当前页面查询参数），生成 `path: '/pages/index/index?room=' + roomCode + '&inviter=' + uid`，好友点开卡片直接拉起对应约战房间或对战大厅。
  3. **实时联机升级**：现行 `vite.config.ts`（L36–115）与 `App.tsx`（L372–423）使用 `fetch('/api/rooms/...')` 850ms 轮询。双端化后，`src/platform/network.ts` 应支持**统一房间传输接口**：
     - 生产态：优先走 `WebSocket`（Web 原生 `WebSocket` / 小程序及小游戏 `wx.connectSocket`，见 `weapp-adapter/src/WebSocket.js`）实现毫秒级状态同步，并在断连时自动降级为轮询；
     - 本地开发 / Vite Preview：继续无缝兼容 `vite.config.ts` 的 `/api/rooms/*` 内存中间件；
     - 离线单文件（`file://`）：自动标识为 `offline` 能力，UI 优雅屏蔽线上房间创建或提示使用「同屏双人对弈」。

### 4.3 胶囊安全区与全屏视口适配公式

参考 `miniprogram-demo/miniprogram/components/navigation-bar/index.js`（L42–50）与 `util.js`（L122–137）：

- 小程序壳在加载 `<web-view>` 前获取：
  - `rect = wx.getMenuButtonBoundingClientRect()`
  - `win = wx.getWindowInfo()`（替代废弃的 `wx.getSystemInfoSync`）
- 向 URL 注入以下物理/逻辑像素参数：
  - `safeTop = win.safeArea.top`
  - `safeBottom = Math.max(0, win.screenHeight - win.safeArea.bottom)`
  - `capTop = rect.top`、`capBottom = rect.bottom`、`capRightOffset = win.windowWidth - rect.right + rect.width + 8`（即右上角需要避让胶囊的总宽度）。
- H5 侧 `src/platform/viewport.ts` 在启动时解析参数（若在普通 Web 浏览器中则全部为 `0` 仅保留 `env(safe-area-inset-*)`），写入 `document.documentElement.style.setProperty(...)`：
  - `--kt-safe-top`、`--kt-safe-bottom`、`--kt-capsule-pad-right`、`--kt-capsule-bar-h`。
- `.setup-topbar` 与 `.battle-topbar`（`src/index.css:70,604`）右侧按钮容器 `.topbar-right-btns`（`src/index.css:643`）自动附加 `padding-top: max(6px, var(--kt-safe-top))` 与 `padding-right: max(10px, var(--kt-capsule-pad-right))`，确保对战时钟、设置/图鉴按钮永远不被微信右上角胶囊遮挡。

### 4.4 包体预算验证（`< 2 MB` 小程序 / `< 4 MB` 小游戏）

| 目标形态 | 组成明细 | 实测 / 预估体积 | 微信官方限制 | 状态 |
| :--- | :--- | :---: | :---: | :---: |
| **微信小程序壳**（方案 A） | `app.js` + `pages/index` + `pages/auth` + `utils/*` | **~65–110 KB** | 主包 ≤ **2,048 KB (2 MB)** | ✅ 裕度 > 94% |
| **H5 / `<web-view>` 远端站** | `dist/assets/index-*.js` (1.8 MB) + `.css` (92 KB) | **1.9 MB**（gzip ~940 KB） | 无包体限制（HTTP/2 + 强缓存） | ✅ 建议将 `hdPixelSprites.ts` 拆 chunk 或转 WebP 进一步加速首屏 |
| **离线单页版** | `release/kill-team-pixel-standalone.html` | **1.7 MB**（gzip 940 KB） | 独立分发文件 | ✅ 保持单文件零依赖 |
| **纯微信小游戏**（方案 B 备选） | 引擎/数据 (~400 KB) + Canvas UI (~250 KB) + `weapp-adapter` (~35 KB) + 分包 `sprites` (~970 KB) | 主包 **~700 KB**，总计 **~1.7 MB** | 主包 ≤ **4,096 KB (4 MB)** / 总包 20 MB | ✅ 满足主包与总包双上限 |

---

## 五、浏览器专有 API 陷阱全量审计与 Shift-Left Lint Gate 规则

以下每一项均来自对 `/home/antigravity/Cirsever/kill-team-pixel/src/` 的全量扫描实测，必须收口到 `src/platform/` 并由自动化脚本 `scripts/lint-game-invariants.mjs` 在 `npm run lint` 与 `npm run build` 阶段强制拦截：

### 5.1 实测代码库中的 6 类平台兼容性陷阱

1. **陷阱一：`localStorage` / `window.localStorage` 裸访问**
   - **现状代码定位**：
     - `src/data/matchmaking.ts:110, 131`（`window.localStorage.getItem / setItem`）
     - `src/engine/llmAi.ts:26, 46`（`localStorage.getItem / setItem`）
     - `src/App.tsx:537, 2333, 2335, 4982, 5001`（`localStorage` / `window.localStorage`）
     - `src/components/SetupScreen.tsx:881, 910`（`localStorage.removeItem / getItem`）
   - **平台风险**：
     - 隐私模式 / WebView 禁用 Cookie 存储时直接抛 `SecurityError`（虽然部分处有 `try/catch`，但分散且无法对接云端与 `wx.setStorageSync`）；
     - 微信小游戏环境下 `wx.getStorageSync` 在 Key 不存在时返回 `""` 而非 `null`（`weapp-adapter/src/localStorage.js:14–15`），若直接用 `if (raw !== null)` 判断将误判为已有数据；
     - 在无异步云同步抽象时，小程序用户换设备或清理微信缓存会丢失 ELO、金币与已解锁队伍。
   - **修复规范**：全库禁止在 `src/platform/` 之外直接出现 `localStorage` / `sessionStorage`，统一调用 `platform.storage.getJson/setJson/remove`。

2. **陷阱二：`AudioContext` / `webkitAudioContext` 硬依赖**
   - **现状代码定位**：`src/engine/sfx.ts:3–10` 直接访问 `window.AudioContext || window.webkitAudioContext`。
   - **平台风险**：
     - 微信小游戏与部分小程序运行时**不存在 `window.AudioContext`**，`weapp-adapter` 也仅适配了 `<audio>` 文件播放（`weapp-adapter/src/Audio.js:16`）；
     - iOS 端 `AudioContext` 初始处于 `suspended`，且小程序内音频被打断（来电/切后台）后需监听 `wx.onAudioInterruptionEnd` 恢复，或降级到 `wx.createWebAudioContext()`（`api-typings/types/wx/lib.wx.api.d.ts:14879`）。
   - **修复规范**：将 `src/engine/sfx.ts` 的上下文创建委托给 `src/platform/audio.ts`，在 Web/WebView 使用 `AudioContext`，在小程序/小游戏环境探测 `wx.createWebAudioContext` 或安全静默降级（不得抛出未捕获异常）。

3. **陷阱三：`100dvh` / `100vh` 视口塌陷与右上角胶囊重叠**
   - **现状代码定位**：
     - `src/index.css:32, 60, 593`（`min-height: 100dvh` / `height: 100dvh`）
     - `src/index.css:2777`（`height: 100vh`）
     - `src/index.css:70, 604, 643`（`.setup-topbar`、`.battle-topbar`、`.topbar-right-btns` 未预留右上角胶囊区与刘海安全区）。
   - **平台风险**：
     - 旧版微信 XWeb / iOS WebView 中 `100dvh` 支持不一致或虚拟键盘弹起后产生错误裁切；
     - `navigationStyle: "custom"` 全屏沉浸模式下，微信右上角胶囊（约 `87px × 32px`）会直接盖住 `.topbar-right-btns` 中的计时器或设置按钮。
   - **修复规范**：样式强制采用 `height: 100vh; height: 100dvh;` 渐进增强 + `--kt-safe-top` / `--kt-capsule-pad-right` / `--kt-safe-bottom` 变量避让。

4. **陷阱四：DOM 专属交互 API（`ResizeObserver`、`setPointerCapture`、`wheel`、`DOMException`）**
   - **现状代码定位**：
     - `src/components/useBoardViewport.ts:49`（`new ResizeObserver(resize)`）
     - `src/components/useBoardViewport.ts:60`（`vp.addEventListener('wheel', onWheel, { passive: false })`）
     - `src/components/useBoardViewport.ts:88, 91`（`setPointerCapture` 与 `DOMException`）
     - `src/components/GuidedTutorialOverlay.tsx:575–603`（`window.innerWidth`、`document.getElementById`、`document.querySelector`）
   - **平台风险**：
     - 若未来编译至微信小游戏或 `kbone` 类环境，这些 API 会直接崩溃；
     - 即使在 `<web-view>` H5 中，移动端双指捏合若未在容器 CSS 设置 `touch-action: none; overscroll-behavior: none;`，极易触发微信浏览器整页下拉露底或页面级缩放。
   - **修复规范**：`ResizeObserver` 必须做特性检测并回退到 `window.addEventListener('resize')`；`setPointerCapture` 捕获全部异常类型而非仅 `DOMException`；棋盘视口必须配置 `touch-action: none`。

5. **陷阱五：硬编码相对路径 `fetch('/api/rooms/...')`**
   - **现状代码定位**：
     - `src/App.tsx:379, 401`
     - `src/components/SetupScreen.tsx:711, 765, 800, 832, 854`
     - `src/engine/llmAi.ts:195, 224`
   - **平台风险**：
     - 相对路径 `/api/rooms/...` 在 `file://`（`kill-team-pixel-standalone.html`）或无同源代理的小程序/CDN 静态站点中必然失败；
     - 微信小程序内所有请求必须使用 `https://` 且命中后台配置的 `request` 合法域名列表（否则在真机直接被客户端拦截）。
   - **修复规范**：所有 `/api/*` 请求一律收敛到 `src/platform/network.ts`，根据运行环境注入 `VITE_API_BASE_URL` 或切换 `wx.request` / `WebSocket` / 离线降级状态提示。

6. **陷阱六：`document.createElement('canvas')` 与 `new Image()` 离屏渲染假设**
   - **现状代码定位**：
     - `src/renderer/pixelSprites.ts:95, 163, 179, 243, 276, 318, 339`（频繁创建离屏 `<canvas>` 与 `new Image()`）
     - `src/components/BattlefieldCanvas.tsx:1185`（`staticTerrainCacheRef.current?.canvas ?? document.createElement('canvas')`）
   - **平台风险**：在小程序原生 Canvas 2D 或小游戏双端迁移时，离屏画布需使用 `wx.createOffscreenCanvas({ type: '2d' })`，图片解码需使用 `canvas.createImage()`（见 `miniprogram-demo/canvas-2d.js:72`）。
   - **修复规范**：在 `src/platform/graphics.ts`（或 `viewport.ts` 配套工具）封装 `createOffscreenCanvas(w, h)` 与 `loadImage(src, hostCanvas?)`，Web 端直出 `document.createElement('canvas')` 与 `new Image()`，小游戏/小程序原生画布端无痛切换微信 API。

---

### 5.2 Shift-Left Lint Gate 自动化检查规则清单（供 `scripts/lint-game-invariants.mjs` 集成）

建议在 `scripts/lint-game-invariants.mjs` 中新增以下 **Platform Safety Gates**，并接入 `npm run lint` 与 `npm run build` 前置检查（**白名单目录：`src/platform/**` 与 `src/__tests__/**` 除外**）：

| 规则 ID | 级别 | 扫描目标 | 检测模式（禁止直接出现） | 修复指引 |
| :--- | :--- | :--- | :--- | :--- |
| `WX-01` | `ERROR` | `src/**/*.{ts,tsx}`（除 `src/platform/**`） | `\b(window\.)?(localStorage\|sessionStorage)\b` | 必须使用 `platform.storage` |
| `WX-02` | `ERROR` | `src/**/*.{ts,tsx}`（除 `src/platform/**`） | `\b(window\.)?(AudioContext\|webkitAudioContext)\b` | 必须使用 `platform.audio` |
| `WX-03` | `ERROR` | `src/**/*.{ts,tsx}`（除 `src/platform/**`） | `fetch\(\s*['"\`]/api/` | 必须通过 `platform.network` 发起房间与云端请求 |
| `WX-04` | `WARN` -> `ERROR` | `src/**/*.{ts,tsx}`（除 `src/platform/**`） | `new ResizeObserver\(` / `setPointerCapture\(` 未做可用性守卫 | 必须通过 `platform` 封装或 `typeof !== 'undefined'` 守卫 |
| `WX-05` | `ERROR` | `src/**/*.css` | 孤立使用 `100dvh` 而前一行缺少 `100vh` 回退；或顶栏 `.topbar-right-btns` 缺少 `--kt-capsule-pad-right` 预留 | 强制 `100vh` 回退与胶囊安全区 CSS 变量 |
| `WX-06` | `WARN` | `src/renderer/**`, `src/components/**`（除 `src/platform/**`） | `document\.createElement\(\s*['"]canvas['"]\s*\)` / `new Image\(` | 逐步收敛至 `platform.graphics` 工厂函数，便于方案 B 复用 |
| `WX-07` | `ERROR` | `wechat-miniprogram/**` 构建产物 | 主包体积检测 `> 1,900 KB`（留 100 KB 安全缓冲） | 自动阻断超 2 MB 微信小程序主包发布 |
| `WX-08` | `ERROR` | `src/data/**`, `src/engine/**` | 任何 `window.` / `document.` / `navigator.` / `fetch` / `wx.` 引用 | 保证核心规则引擎 100% 纯 TypeScript 与环境无关性，可在 Node/Vitest/Web/小游戏无依赖运行 |

---

## 六、分阶段实施与验证清单

1. **Phase 1 — 平台抽象收口（零 UI 破坏）**：
   - 建立 `src/platform/` 模块，将 `matchmaking.ts`、`llmAi.ts`、`sfx.ts`、`App.tsx`、`SetupScreen.tsx` 中的裸浏览器 API 全部替换为 `platform.*`；
   - 在 `src/index.css` 注入 `--kt-safe-top`、`--kt-safe-bottom`、`--kt-capsule-pad-right` 变量与 `touch-action: none`。
2. **Phase 2 — Shift-Left Gate 上线**：
   - 将 `WX-01 ~ WX-08` 写入 `scripts/lint-game-invariants.mjs`，确保 `npm run lint`、`npm test`、`npm run build`、`npm run build:standalone` 全绿。
3. **Phase 3 — 微信小程序壳工程落地 (`wechat-miniprogram/`)**：
   - 创建 `wechat-miniprogram/` 工程，接入 `wx.login()` -> `/api/auth/wechat` -> `wxTicket` URL 握手、`wx.getMenuButtonBoundingClientRect()` 胶囊测算与 `onShareAppMessage` 房间号直邀。
4. **Phase 4 — 真机验证矩阵**：
   - **Web / Mobile Safari / Chrome**：验证 `dist/` 与 `release/kill-team-pixel-standalone.html` 离线功能完整；
   - **微信开发者工具 + iOS/Android 真机**：校验右上角胶囊不遮挡顶栏时钟/按钮、双指捏合棋盘不触发容器回弹、切后台再切回音效正常恢复、分享卡片携带 `?room=XXXX` 可直接拉起约战入座。
