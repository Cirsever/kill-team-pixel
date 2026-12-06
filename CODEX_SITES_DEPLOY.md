# Codex `gpt-6.2-sol` (High) 同步与 `@Sites` 独立网页部署指南

本项目已完成全部游戏代码、静态构建产物（`dist/`）与单文件独立版（`release/kill-team-pixel-standalone.html`）同步打包，并内置了供 Codex 自动读取的根目录 [`AGENTS.md`](./AGENTS.md)。

---

## 方式一：在当前终端 / 本地使用 Codex CLI (`gpt-6.2-sol` High) 一键同步与构建

1. **登录你的 ChatGPT / Codex 账号**（`@Sites` 托管绑定在你的个人/团队 ChatGPT 账号下，需先完成一次设备码授权）：
   ```bash
   codex login --device-auth
   ```
2. **执行一键同步脚本**（固定使用 `gpt-6.2-sol` + `model_reasoning_effort="high"`）：
   ```bash
   bash scripts/deploy-codex-site.sh
   ```

---

## 方式二：在 Codex App / ChatGPT `@Sites` 中发布公开可访问网页（推荐给外部玩家直接打开）

OpenAI 的 **Sites (`@Sites`)** 会将站点托管在 Cloudflare 边缘网络上，并支持一键开启 **Public（任何人持链接可玩）**。

1. 将本仓库（`/home/antigravity/kill-team-pixel`）在 **Codex Desktop / Web** 中打开（或上传 `release/kill-team-pixel-standalone.html` / 连接 GitHub 仓库）。
2. 模型切换为 **`Codex Sol 6.2` (`gpt-6.2-sol`) · `High` 推理档位**。
3. 直接发送以下提示词即可自动部署并生成外部公开链接：

```text
@Sites 请读取仓库根目录的 AGENTS.md，将《杀戮小队：战棋对弈 (Kill Team: Chibi Ops)》部署为一个独立的公开网页应用：
1. 运行 npm run build 使用 ./dist 作为前端静态站点产物（同时补齐 /api/rooms/:code 轻量内存或 KV 约战房间同步路由，让 4 位房间号跨设备联机也能直接使用）；
2. 验证移动端竖屏与桌面端三栏响应式布局、WebAudio 音效与本地段位存档正常；
3. 部署完成后输出 Sites 预览链接，并指引开启 Share -> Link access -> Public 供外部玩家直接访问游玩。
```

4. 部署卡片生成后，点击右上角 **`Share` → `Link access` → 选择 `Public (Anyone with the link)`**，即可把生成的独立网址发给任何朋友或测试玩家直接在手机/电脑浏览器游玩！
