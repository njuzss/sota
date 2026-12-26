# SOTA 话题研究

[设计文档](./DESIGN.md) · [ChatGPT 与 Dot 任务约定](./TASK_PROMPT.md)

## 本机

从 SOTA 仓库根目录进入 `topic-radar/` 后运行以下命令。

    npm test
    npm start

打开 http://127.0.0.1:8789。仅本机默认口令是 local-radar，可用 ADMIN_TOKEN 设置。按需配置 RUNNER_TOKEN 给任务使用。SQLite 会应用 migrations 下的同一套 SQL。测试使用独立内存库。

管理页可收藏、研究一次或持续追踪。一次性研究完成后自动暂停。内置管理页支持领取并下载批次、导入逐话题结果、测试事件和公开报告发布。演示和调试可以用私有批次文件与结构化结果来回交接。

GitHub Pages 版 SOTA 在 /research/ 建立独立目录。构建本机预览时可以设 VITE_TOPIC_RADAR_ORIGIN=http://127.0.0.1:8789，从条目点击收藏、研究或追踪会将草稿预填到管理页。已发布报告使用 data/research/<job_id>.json，公开地址为 /sota/research/?id=<job_id>。

## Cloudflare

wrangler.sqlite.toml 部署 Worker 和其专用 SQLite Durable Object。对象第一次访问时在事务中应用迁移。wrangler.toml 也支持 D1，需填写专用 D1 数据库 ID 并先应用迁移。配置 ADMIN_TOKEN 和 RUNNER_TOKEN 为两个独立的高熵密钥。授权发布到 GitHub 时，使用只对 SOTA 仓库具备 Contents 写权限的专用密钥 GITHUB_TOKEN 并设置 PUBLIC_REPORTS_REPO=njuzss/sota。SOTA 的 Actions 配置项 VITE_TOPIC_RADAR_ORIGIN 对应 Worker 的 HTTPS 地址。

Worker 的五分钟定时器负责 Webhook 投递和失败重试。定时研究由 ChatGPT 任务执行。由 Agent 执行的立即研究采用 MCP 事件及相同的领取、结果协议。

为 MCP 回调配置经核验的 OpenAI HTTPS origin 白名单 MCP_CALLBACK_ORIGINS。部署选定的客户端接入要能向 /mcp 发送单独的任务认证。首次连通使用 radar.test，后台会分别显示 Webhook 接收数和 Dot 回执。具备自定义远程 MCP 与订阅资格后，在 Dot 中保存对应订阅指令。任务提示见 [TASK_PROMPT.md](./TASK_PROMPT.md)。

## 验收边界

本机测试会模拟 MCP 接收端和 GitHub。生产验收依次记录真实订阅、真实回执、真实结果、GitHub 读回、SOTA 页面可查。公开报告发布通过管理端的独立入口发起，研究结果默认进入私有时间线。
