# 个人图书馆 · Cloudflare 部署

[馆主管理](https://fxleyu-library-admin.fxleyu.workers.dev/) 在 Cloudflare Workers 运行。[公开书架](https://fxleyu.github.io/library/) 由 GitHub Pages 托管。推送到 `master` 会触发 [Pages 工作流](../../.github/workflows/pages.yml)，不会部署 Worker。

| 服务 | 入口与资源 | 绑定 | Cloudflare Secrets |
| --- | --- | --- | --- |
| `fxleyu-library-admin` | [admin.mjs](admin.mjs) 和 [public/](public/) | 私库 `DB`、发布库 `PUBLIC_DB`、静态资源 `ASSETS`、内部服务 `VISION` | `GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET`，可选 `WEREAD_API_KEY` |
| `fxleyu-library-vision` | [vision.mjs](vision.mjs)，仅供管理端调用 | 不绑定数据库，不开放公网路由 | 可选 `OPENAI_API_KEY` |
| `fxleyu-library-snapshot` | [snapshot.mjs](snapshot.mjs)，校验 GitHub Actions OIDC | 只绑定发布库 `PUBLIC_DB` | 无 |

入口文件来自线上已部署的 JavaScript 包。管理端的发布提示已合入静态脚本，修改时直接编辑 `public/`。快照服务内含 jose，授权见 [LICENSE.jose.md](LICENSE.jose.md)。Jekyll 排除了整个 `cloudflare/` 目录。仓库本身公开，切勿提交真实密钥、Cookie、导出的备份或私库数据。

## 1. 准备本地配置

在仓库根目录使用 [.node-version](../../.node-version) 指定的 Node.js。以下命令在同一终端执行，Wrangler 固定到试打包所用版本。

```sh
npm ci
npm run check
cd cloudflare/library
library_wrangler() {
  npx --yes wrangler@4.172.1 "$@"
}
library_wrangler login
library_wrangler whoami
for target in vision snapshot admin; do
  cp -n "wrangler.$target.example.toml" "wrangler.$target.local.toml"
done
```

**现网更新**直接复用 Cloudflare 控制台中的两个 D1 数据库。将私库 `fxleyu-library-private-v1` 的 ID 填入管理端配置的 `DB`，将发布库 `fxleyu-library-published-v1` 的同一个 ID 填入管理端和快照服务的 `PUBLIC_DB`。只修改被 Git 忽略的 `*.local.toml`。已有数据库和密钥的环境可跳至第 3 步。

管理端的 `ORIGIN` 必须是实际 HTTPS 源地址，末尾不带斜杠。保留 `run_worker_first = true`，让页面和脚本都先经过登录校验。识别服务通过内部服务绑定调用，保持 `workers_dev` 和 `preview_urls` 关闭，不添加自定义域名或路由。参见 [静态资源绑定](https://developers.cloudflare.com/workers/static-assets/binding/) 和 [服务绑定](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/)。

## 2. 仅新环境初始化 D1

先创建两个库，再按上节填写 ID。迁移只创建表和索引，依据 Worker 的读写需求整理。已有库如需迁移，先比对表结构、备份并检查待执行的 SQL。详见 [D1 命令](https://developers.cloudflare.com/d1/cli-commands/)。

```sh
library_wrangler d1 create fxleyu-library-private-v1
library_wrangler d1 create fxleyu-library-published-v1
# 填好两个本地配置中的 D1 ID 后继续
library_wrangler d1 migrations apply DB --remote --config wrangler.admin.local.toml
library_wrangler d1 migrations apply PUBLIC_DB --remote --config wrangler.admin.local.toml
```

[私库](migrations/private/) 保存藏书、笔记、登录会话和调用计量。[发布库](migrations/public/) 保存当前和上一版书目及封面。新库需在管理页录入或通过「备份」恢复馆主自有数据，再确认首次发布。仓库中的 `_data/library.json` 是公开样本，无法恢复私库。

## 3. 检查和部署 Worker

先核对账号、服务名、数据库和绑定。记录现网版本，检查本地配置中已无 `REPLACE_WITH_` 占位符。三个试打包都通过后再执行部署。只改管理页面时，单独部署管理端即可。

```sh
for target in vision snapshot admin; do
  library_wrangler deploy --dry-run --config "wrangler.$target.local.toml" || break
done
```

```sh
library_wrangler deploy --config wrangler.vision.local.toml
library_wrangler deploy --config wrangler.snapshot.local.toml
library_wrangler deploy --config wrangler.admin.local.toml
```

管理端和识别服务配置了 `keep_vars = true`，以保留控制台管理的变量。管理端的 `VISION_ENABLED`、`WEREAD_ENABLED` 在缺省时关闭，按需设为字符串 `"true"`。更新前核对现网开关、可选的 `OPENLIBRARY_CONTACT` 和识别服务的 `OPENAI_SEARCH_MODEL`、`OPENAI_VISION_MODEL`。参见 [Wrangler 配置说明](https://developers.cloudflare.com/workers/wrangler/configuration/)。

## 4. 首次配置或轮换密钥

在 [GitHub OAuth App](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app) 中将主页设为管理端地址，回调设为 `https://fxleyu-library-admin.fxleyu.workers.dev/auth/callback`。登录后还会核对馆主的 GitHub 数字 ID。

在对应 Worker 的「设置 → 变量和机密」中选择 **Secret**，或用下列命令逐项交互输入。只执行需要配置的项目。`secret put` 会立即部署新版本。不要将值写入 TOML、前端、命令参数、GitHub Actions 或日志。[Cloudflare Secrets 说明](https://developers.cloudflare.com/workers/configuration/secrets/)

```sh
library_wrangler secret put GITHUB_CLIENT_ID --config wrangler.admin.local.toml
library_wrangler secret put GITHUB_CLIENT_SECRET --config wrangler.admin.local.toml

# 可选。配置后再在管理端开启对应功能
library_wrangler secret put WEREAD_API_KEY --config wrangler.admin.local.toml
library_wrangler secret put OPENAI_API_KEY --config wrangler.vision.local.toml
```

迁移到其他账号或仓库时，同步核对管理端的 `OWNER_ID` 和站点地址、OAuth 回调、快照服务的仓库 ID 与工作流白名单，以及 [拉取脚本](../../scripts/pull-library.mjs) 和 Pages 工作流中的域名、仓库与分支限制。

## 5. 验收、发布与回滚

1. 未登录访问管理站首页应显示 GitHub 登录入口，访问 `/admin.js` 和 `/api/state` 应返回 401。匿名访问[快照清单](https://fxleyu-library-snapshot.fxleyu.workers.dev/release/manifest) 应返回 403。
2. 馆主登录后，进入「发布」核对预览。确认后，所选图书的封面、载体、藏本位置和关联笔记都会公开。未选择的书、未关联笔记及微信读书在线数据不进入快照。仅保存编辑不会更新公开书架。
3. 要立即同步，在 [Actions](https://github.com/fxleyu/fxleyu.github.io/actions/workflows/pages.yml) 选择 `master` 并运行工作流，或在仓库执行 `gh workflow run pages.yml --ref master`。定时检查设在每小时第 17 分钟，版本未变时跳过。生产构建拉取最新快照并校验封面摘要，不会回写仓库中的样本。
4. 核对管理端「已提交版本」与 [线上版本](https://fxleyu.github.io/library/version.json)，再检查书架、详情和封面。快照失败时先查 Actions 的 snapshot 步骤及两端的发布库绑定。
5. 书目有误时在「发布 → 查看上一版」核对并恢复，再运行 Pages 工作流。Worker 代码有误时在 Cloudflare 的部署记录中回滚对应服务。代码回滚不会恢复 D1 数据，书目下架也不会删除已经提交到 Git 历史的公开样本。
