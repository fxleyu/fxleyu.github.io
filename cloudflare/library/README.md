# 个人图书馆 · Cloudflare 部署

[馆主管理](https://fxleyu-library-admin.fxleyu.workers.dev/) 在 Cloudflare Workers 运行。[公开书架](https://fxleyu.github.io/library/) 由 GitHub Pages 托管。推送到 `master` 会触发 [Pages 工作流](../../.github/workflows/pages.yml)，不会部署 Worker。

| 服务 | 入口与资源 | 绑定 | Cloudflare Secrets |
| --- | --- | --- | --- |
| `fxleyu-library-admin` | [admin.mjs](admin.mjs) 和 [public/](public/) | 私库 `DB`、发布库 `PUBLIC_DB`、静态资源 `ASSETS`、内部服务 `VISION` | `GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET`，可选 `WEREAD_API_KEY` |
| `fxleyu-library-vision` | [vision.mjs](vision.mjs)，仅供管理端调用 | 不绑定数据库，不开放公网路由 | 可选 `OPENAI_API_KEY` |
| `fxleyu-library-snapshot` | [snapshot.mjs](snapshot.mjs)，校验 GitHub Actions OIDC | 只绑定发布库 `PUBLIC_DB` | 无 |

入口文件来自线上已部署的 JavaScript 包。管理端的发布提示已合入静态脚本，修改时直接编辑 `public/`。快照服务内含 jose，授权见 [LICENSE.jose.md](LICENSE.jose.md)。Jekyll 排除了整个 `cloudflare/` 目录。仓库本身公开，切勿提交真实密钥、Cookie、导出的备份或私库数据。

## 微信读书与豆瓣

- 在「我的藏书 → 手动录入」用书名或 ISBN 查找。自动查找优先查询微信读书和豆瓣，也可以只查其中一家或只在馆内匹配。豆瓣链接指向具体版本，微信读书的百分制评分与豆瓣评分分开显示。拍照录入后的联网补全也使用这两个来源。查书的 OpenAI 辅助默认关闭，拍照识别本身仍需 OpenAI。参见微信读书 Skill 的[搜索](https://github.com/Tencent/WeChatReading/blob/main/skills/search.md)和[图书详情](https://github.com/Tencent/WeChatReading/blob/main/skills/book.md)。
- 在[微信读书管理页](https://fxleyu-library-admin.fxleyu.workers.dev/#weread)点「读取书架」，按书名、作者、分类、载体或导入状态筛选，勾选后点「导入或更新」。切换筛选会保留勾选。只导入选中的电子书或有声书，与同 ISBN 的纸书分开保留。参见[书架](https://github.com/Tencent/WeChatReading/blob/main/skills/shelf.md)。
- 「新书列入下次公开发布」默认勾选。全选跳过私密阅读的书，逐本勾选导入的私密新书仅自己可见。已导入的书保留原范围，需要时勾选「将选中的已有藏书也列入下次发布」，此选项跳过私密阅读的书。也可以单独编辑图书的公开范围。请在「发布」核对预览并确认，之后才能在 GitHub Pages 看到变动。
- **划线、章节想法和单本阅读统计默认随书公开**。导入时可分别取消勾选，关闭后仍在私库同步。旧书请从书架重新勾选，点「导入或更新」。再次导入不会自动打开已关闭的选项。章节想法只展示自己的正文，不重复附上所引用的原文。单本统计按可用数据展示进度、时长和上次阅读或收听时间。
- 在「我的藏书 → 编辑」逐本调整三个开关。也可逐条删除划线和想法，或删除本书统计，保存后生效。删除只影响图书馆副本，微信读书中的原始笔记仍可单独导出。重新导入时会跳过已删除的条目。如需恢复单本统计，先在编辑页重新开启该项并保存，再点「更新进度」。
- 「导入微信读书评价」默认勾选。电子书按接口实际返回展示[微信读书评分和人数](https://github.com/Tencent/WeChatReading/blob/main/skills/book.md)、可核对的评分分布、[点评统计和资深会员推荐率](https://github.com/Tencent/WeChatReading/blob/main/skills/review.md)，以及[我的整书评价](https://github.com/Tencent/WeChatReading/blob/main/skills/notes.md)的正文、星级、日期和评价时的读完状态。只提取全站汇总数字，不导入其他读者的正文、身份或好友信息。导入时跳过明确标为私密或已删除的评价、章节想法和划线。有声专辑不调用电子书评价和笔记接口。
- 重新勾选可刷新评价。全站统计和我的整书评价分栏保存，手动修改或清空的栏位不再自动覆盖，馆内原创短评独立保留。三者在公开快照中合并为纯文本 `review`，详情页转义显示。个人评价分页未取全或超过 12000 字符时保留原值，分页过多可单选该书重试。
- 从微信书架导入时每批最多 3 本，自动补充缺失的书目信息和豆瓣评分，保留已有资料和馆内笔记。查询豆瓣时只发送 ISBN 或已有的条目标识。非私密电子书缺少 ISBN 时，才会尝试发送书名查询。无法确认版本的字段留空。
- 已导入的书缺分时，点「补齐豆瓣评分」。每批核对最多 3 本有 ISBN 或豆瓣链接的书，只补缺失的评分、条目链接和核对日期，保留进度和公开范围。查询超时、网络故障或豆瓣服务端错误会重试一次。遇到访问限制时，后续批次暂停查询豆瓣。
- 「豆瓣查询记录」显示最近 50 条导入补分和重查结果，包括查询阶段、耗时、请求次数、可用的 HTTP 状态和未补齐的原因。私库只通过馆内图书 ID 关联书目，删除藏书时同步清除其记录。日志不存书名、ISBN、请求内容或密钥，也不随备份或公开书架导出。旧版本未保存的记录无法追溯。
- 「更新进度」和「更新全部进度」只同步阅读状态和单本统计，保留书目、评价、笔记和公开设置。微信读书账号的汇总统计仅馆主可见。进入微信读书页时自动同步本月统计，切换到本周、今年或全部时间时刷新对应周期。每个周期只保留最近一次成功的结果。参见[阅读统计](https://github.com/Tencent/WeChatReading/blob/main/skills/readdata.md)。
- 点「读取笔记本」后勾选图书，选择 Markdown 或 JSON，再点「导出所选」。也可点「查看笔记 → 导出本书」。单本搜索只筛选显示内容，导出时保留全书笔记。划线、想法和点评按阅读顺序排列，含可用的章节、引用、日期和原文链接。书签只统计数量。参见微信读书 Skill 的[个人笔记接口](https://github.com/Tencent/WeChatReading/blob/main/skills/notes.md)。
- 每次导出仅下载一个文件。若某本读取失败，本次不会下载。保持窗口打开并重试，可复用已读取的笔记。关闭窗口会停止读取并清除临时记录。文件仅供个人保管，不写入馆内，也不能用来恢复藏书。
- [阅读笔记](https://fxleyu-library-admin.fxleyu.workers.dev/#notes) 按藏书分组，最近有笔记的书排在前面，未关联的笔记单列在最后。展开书名可按章节查看馆内笔记、微信读书划线和想法，包括未公开的内容。可按来源、类型、书名或正文查找。点「管理微信笔记」调整整本书的分享设置，点「定位」跳到对应条目。整书评价和单本统计仍在藏书中查看。只读取、导出微信笔记本或更新进度不会将笔记导入馆内。
- 书库 JSON 备份保留已导入的书目、评价、来源标识、公开设置及删除标记，不含微信读书划线、章节想法、单本统计或账号汇总统计。恢复后可从微信书架重新同步。单次恢复上限为 5000 本书、5000 条笔记和 20 MiB。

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

已有环境升级微信读书功能时，只需部署管理端代码和静态资源。首次成功同步统计会自动在私库创建 [weread_stats 表](migrations/private/0002_weread_stats.sql)，首次记录豆瓣查询结果会创建 [rating_checks 表](migrations/private/0003_rating_checks.sql)，不改变发布库。管理端同步微信读书需开启 `WEREAD_ENABLED` 并已配置对应 Secret。单独补齐豆瓣评分无需调用微信读书。

公开的划线、章节想法和单本统计沿用快照中每本书的 `notes` 数组。已接入微信读书的环境无需新增配置、迁移数据库或重新部署快照 Worker。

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
2. 馆主登录后，进入「发布」展开预览，核对所选图书的阅读状态、封面、载体、评价、藏本位置、馆内关联笔记及开启公开的微信读书划线、章节想法和单本统计。未选择的书、未关联笔记和账号汇总统计不进入快照。关闭或删除已上线的内容后，须重新确认发布并等待 Pages 更新。
3. 要立即同步，在 [Actions](https://github.com/fxleyu/fxleyu.github.io/actions/workflows/pages.yml) 选择 `master` 并运行工作流，或在仓库执行 `gh workflow run pages.yml --ref master`。定时检查设在每小时第 17 分钟，版本未变时跳过。生产构建拉取最新快照并校验封面摘要，不会回写仓库中的样本。
4. 核对管理端「已提交版本」与 [线上版本](https://fxleyu.github.io/library/version.json)，再检查书架、详情和封面。快照失败时先查 Actions 的 snapshot 步骤及两端的发布库绑定。
5. 书目有误时在「发布 → 查看上一版」核对并恢复，再运行 Pages 工作流。恢复上一版可能重新公开后来已关闭或删除的内容，请先核对该版预览。Worker 代码有误时在 Cloudflare 的部署记录中回滚对应服务。代码回滚不会恢复 D1 数据，书目下架也不会删除已经提交到 Git 历史的公开样本。
