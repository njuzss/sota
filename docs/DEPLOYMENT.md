# Deployment and task cutover

目标仓库：njuzss/sota，main。正式网址目标：https://njuzss.github.io/sota/。

## Initial deployment

1. 源码、workflow 和通过公开范围审查的日报推送 main。
2. 进入 https://github.com/njuzss/sota/settings/pages ，在 Build and deployment → Source 选择 GitHub Actions。不要修改旧 njuzss/ai 设置。
3. 在 https://github.com/njuzss/sota/actions/workflows/deploy.yml 手动 Run workflow（或等下一次 main/data/reports push）。默认无需 secrets/PAT。
4. 以 deploy job 的 github-pages environment URL 和成功状态为准，然后实际打开首页、搜索、归档和日期链接并刷新。源码推送、CI 成功或 configure-pages 步骤存在不等于已上线。

使用 GitHub 官方 configure-pages、upload-pages-artifact 和 deploy-pages：
https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages

## Source delivery

唯一写入路径见 REQUIREMENTS.md。任务必须先 fetch 最新路径/SHA，再 create/update，并读回解析；冲突/限流有限重试。任务不写构建产物或其他频道。新 raw commit 自动触发 Pages 构建，不需要任何本地服务在线。

三个完整可替换 Prompt 见 TASK_PROMPTS.md。现有选题/原始来源/图片/证据/市场情景规则保留；只有交付方式和校验改为 GitHub。**当前没有改动任何线上任务，也没有创建任务或改时间。**

用户确认切换后，先在现有前沿或 Trending 任务中替换对应完整 Prompt，并核对实际后台的执行时间。先验证一次 GitHub 写入→读回→Actions→Pages 可见，再切换另两个。旧记录为前沿/Trending 每日 08:00，市场周一至周五 15:30（Asia/Shanghai），应以用户后台当前实际设置为准。

## Failure and rollback

- 独立严格审计 `npm run validate:reports` 返回非零时，查看相对源路径/解析原因。
- 一条坏 JSON 被隔离，其他合法历史继续发布；无有效内容的错误构建失败，上一次成功 Pages 不变。空 source 且无错误可发布诚实空态。
- 缺报不删除历史、不伪造，不使用上日稿冒充今日。图片 403/404 降级不阻塞正文。
- 部署失败到 Actions 查日志并重跑。静态页面只能呈现上一次生效版本，不自动检测尚未生效的新失败。
- 回退代码/日报：在 njuzss/sota 对问题提交执行 git revert 并推送 main，让工作流重建。原稿 Git 历史可恢复；不删除 Drive 原件或旧项目。
- 任务交付回退需用户确认，恢复其保留的旧 Prompt 与来源。新站验证稳定之前，旧本地服务不主动停用。

## 热门项目偏好服务

1. 先把本版代码及初始 `data/preferences/trending.json` 合入 `njuzss/sota` 的 `main`。文件是唯一持久化来源，保留已有条目。Worker 遇到缺失、未知版本或损坏文件时会返回错误。
2. 在 Cloudflare 选择要部署的账户。在 GitHub 创建仅对 `njuzss/sota` 有 Contents 读写权限的 fine-grained PAT。为管理员另生成高熵随机口令，并保存在密码管理器。Worker 使用固定仓库、分支和文件路径。管理员在浏览器只输入管理员口令。
3. 在仓库根目录运行以下命令，通过 Wrangler 的交互式安全输入设置两个 Worker secrets。首次部署至 secrets 配好之前，API 返回服务未配置。

   ```sh
   npx wrangler@4 deploy --config worker/wrangler.toml
   npx wrangler@4 secret put GITHUB_TOKEN --config worker/wrangler.toml
   npx wrangler@4 secret put ADMIN_TOKEN --config worker/wrangler.toml
   ```

4. 在 GitHub Actions 的仓库 **Variables** 中设置 `VITE_PREFERENCES_WORKER_ORIGIN`，值为部署输出中的 HTTPS origin（无路径、无末尾斜线）。此变量只包含公开地址。手动运行一次 Deploy SOTA 将地址编入网页。Worker 的 `ALLOWED_ORIGINS` 默认允许 `https://njuzss.github.io`；使用自定义域时改为对应 origin 后重新部署。
5. 打开「热门项目 → 项目黑名单」，点击「同步最新黑名单」验证管理员口令及 GitHub 读取。拉黑一次再撤销，检查 GitHub 产生两次文件变更，以及管理页读回的状态。使用独立 PAT 写入会触发偏好路径上的 Pages 发布。浏览器标签页在云端确认后立即更新；其他设备可点击同步，或在自动出版后刷新查看快照。
6. 黑名单文件在 main 可读后，将 [热门项目任务规则](../TASK_PROMPTS.md#3-daily-trending-projects) 的「用户偏好与重复推荐」替换进当前已启用、每次新开会话且向 `data/reports/trending/` 交付的 ChatGPT 云端任务，保留任务中的其余交付规则、时区、调度与启用状态。保存后读回，核对选题开始与每次写入前两次检查及失败停止条件。

本地调试可用 `npx wrangler@4 dev --config worker/wrangler.toml --var ALLOWED_ORIGINS:http://127.0.0.1:5173`，在 Vite 启动环境设置 `VITE_PREFERENCES_WORKER_ORIGIN=http://127.0.0.1:8787`。Wrangler 从本地已忽略的 `worker/.dev.vars` 读取 secrets。使用真实 PAT 时本地 Worker 同样写入 main；自动测试使用模拟 GitHub 服务。口令仅在标签页内存中保留，刷新或退出后重新输入。轮换口令或 PAT 时重新执行对应的 secret put。


正式 Pages 构建还会沿 main 的提交顺序读取每份热门项目稿件交付时的黑名单。即使生产者漏检，命中项目的该期热门稿也会进入「出版状态 → 解析失败」，同日其他有效频道继续出版。修正该份稿件后可重新出版。以后拉黑或解除某个项目仅改变新交付的校验规则。该检查使用部署工作流全量 checkout 的 `BUILD_COMMIT`；普通本地预览可在完整克隆中设置同一变量复现。
