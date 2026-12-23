# 个人图书馆 · Cloudflare 部署

[馆主管理](https://fxleyu-library-admin.fxleyu.workers.dev/) 在 Cloudflare Workers 运行。[公开书架](https://fxleyu.github.io/library/) 由 GitHub Pages 托管。推送到 `master` 会触发 [Pages 工作流](../../.github/workflows/pages.yml)，不会部署 Worker。

| 服务 | 入口与资源 | 绑定 | Cloudflare Secrets |
| --- | --- | --- | --- |
| `fxleyu-library-admin` | [admin.mjs](admin.mjs) 和 [public/](public/) | 私库 `DB`、发布库 `PUBLIC_DB`、静态资源 `ASSETS`、内部服务 `VISION` | `GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET`，可选 `WEREAD_API_KEY`、`GITHUB_DISPATCH_TOKEN` |
| `fxleyu-library-vision` | [vision.mjs](vision.mjs)，仅供管理端调用 | 不绑定数据库，不开放公网路由 | 可选 `OPENAI_API_KEY` |
| `fxleyu-library-snapshot` | [snapshot.mjs](snapshot.mjs)，校验 GitHub Actions OIDC | 只绑定发布库 `PUBLIC_DB` | 无 |

入口文件来自线上已部署的 JavaScript 包。管理端的发布提示已合入静态脚本，修改时直接编辑 `public/`。快照服务内含 jose，授权见 [LICENSE.jose.md](LICENSE.jose.md)。Jekyll 排除了整个 `cloudflare/` 目录。仓库本身公开，切勿提交真实密钥、Cookie、导出的备份或私库数据。

## 同一本书有多个藏本

在[我的藏书](https://fxleyu-library-admin.fxleyu.workers.dev/#books)按实体书、电子书或有声书筛选。书架分别统计书种和藏本数。一本书的实体版和电子版关联后算 1 种书、2 个藏本。搜索「纸书」「纸质书」也能匹配实体书。

- **一个 ISBN 对应一条书目。** 系统校验 ISBN 并把 ISBN-10 转为 ISBN-13。手动、拍照、微信书架和备份恢复都会把相同 ISBN 的不同载体归入原书目。每种载体只能添加一次。缺少 ISBN 的书不会因为编号为空而自动合并。
- 从「新增藏本」或「管理藏本」点「＋ 新增其他载体」，核对预填的书目资料后保存。需要同步微信进度和笔记时请从微信书架导入。在「管理藏本」中可分别编辑、记笔记，各藏本独立保存阅读状态、位置、笔记和公开设置。
- 不同 ISBN 的版本或无 ISBN 的藏本可以手动关联。书名或豆瓣条目相同时可从「关联藏本（有匹配）」进入，也能搜索其他译名。勾选后点「核对关联」，核对整组藏本、译本和分卷再确认。「解除书目关联」会一起移出该 ISBN 的所有藏本，同一 ISBN 内不能拆分。两种备份都保留关联，恢复时只在同批新增藏本之间重建手动关联。
- 阅读笔记按书汇总，每条笔记仍归属原藏本。筛选和批量加入发布只作用于满足所有条件的藏本。提交发布后，读者可在详情切换公开藏本，原详情链接仍然有效。只有一个藏本公开时，书架不显示其他藏本的存在。

## 批量把藏书加入发布

手动新增和拍照录入的新书默认勾选「列入下次公开发布」，可在入库前关闭。编辑已有书、补资料、更新进度和恢复备份都保留原有公开选择。**加入发布只改变馆内设置，仍需馆主核对预览并提交。**

1. 打开[我的藏书](https://fxleyu-library-admin.fxleyu.workers.dev/#books)，可先按分类、阅读状态或关键词筛选，或在「全部公开设置」中选「下次发布不包含」。
2. 点击搜索栏下的「批量加入发布」。可逐本勾选或全选当前筛选结果，包含尚未加载的书目。若有多种载体，可点「只选实体书」。已经列入发布的书不重复添加，已知的微信私密书需要逐本编辑。
3. 点击「加入并预览」。仅更新所选书的公开开关，保留微信内容分享设置。请核对本次完整书架，注意藏本位置、评价、关联笔记和启用分享的微信内容。选错时，到藏书编辑中取消勾选即可。
4. 在[发布](https://fxleyu-library-admin.fxleyu.workers.dev/#publish)页确认后提交。显示「已提交 · 等待上线」时无需再次提交，待 Pages 更新后刷新上线状态。

## 查书与补齐评分

- 在[我的藏书](https://fxleyu-library-admin.fxleyu.workers.dev/#books)点「手动录入」，用书名、ISBN 或豆瓣链接查书，选好版本再补资料。自动查找优先查询微信读书和豆瓣，也可指定来源或只在馆内匹配。微信读书评分和豆瓣评分分开显示。参见微信读书 Skill 的[搜索](https://github.com/Tencent/WeChatReading/blob/main/skills/search.md)和[图书详情](https://github.com/Tencent/WeChatReading/blob/main/skills/book.md)。
- 拍照录入点「开始识别」后，压缩照片会发送到 OpenAI 并消耗 API 额度。可另选辅助查书，按识别结果逐本核对版本。查书时的 OpenAI 辅助默认关闭。
- 「我的藏书」可核对全库缺分图书，包括纸书。「微信读书」页只补微信书架导入的书。每批最多 3 本，按 ISBN 或豆瓣链接核对，缺少两者时请先编辑书目。只补缺失的评分、条目链接及核对日期，不覆盖已有评分、进度或公开范围。
- 「豆瓣查询记录」列出最近 50 条核对结果、查询阶段、耗时、请求次数、可用的 HTTP 状态和缺分原因。超时、网络故障或豆瓣服务端错误会重试一次。遇到访问限制时暂停后续豆瓣查询。记录用馆内图书 ID 关联，随书删除，不存书名、ISBN、请求内容或密钥，不进入备份或公开书架。

## 从微信书架选书

1. 在[微信读书](https://fxleyu-library-admin.fxleyu.workers.dev/#weread)点「从微信书架选书」，也可从「我的藏书」直接导入。按书名、作者、分类、载体或导入状态筛选，切换筛选保留勾选。全选会跳过私密阅读的书，可逐本勾选。电子书、有声书与同 ISBN 的纸书分开保留。参见[书架接口](https://github.com/Tencent/WeChatReading/blob/main/skills/shelf.md)。
2. 点「核对分享范围」，逐本查看下次发布的范围、保留的设置和关闭的分享项。新书默认列入下次发布，私密新书仅自己可见。已有书保留原范围，可勾选将非私密旧书加入公开书架。微信后来改为私密的书若仍在公开范围内，请到「发布」核对是否撤下。
3. 确认导入和更新的本数。每批最多 3 本，保留馆内笔记，补充缺少的书目信息和豆瓣评分。按 ISBN 或已有条目标识查豆瓣，非私密电子书缺少 ISBN 时才尝试按书名查询。无法确认版本的字段留空。
4. **导入只更新馆内数据。** 到[发布](https://fxleyu-library-admin.fxleyu.workers.dev/#publish)核对预览并确认，等 GitHub Pages 完成更新后读者才能看到变化。公开图书的藏本位置、关联馆内笔记和评价也会随书公开。

**划线、章节想法和单本阅读统计默认随书公开。** 导入时可分别取消勾选，关闭分享后仍在馆内同步，再次导入不会自动打开已关闭的选项。章节想法只展示自己的正文。单本统计按可用数据展示进度、时长和上次阅读或收听时间。可在「我的藏书 → 编辑」逐本调整，逐条删除划线和想法，或删除本书统计。删除仅影响馆内副本，后续同步会跳过已删除的条目。要恢复单本统计，重新开启该项并保存，再更新进度。

「同步微信读书评分和我的整书评价」默认勾选。电子书按接口返回展示[评分和人数](https://github.com/Tencent/WeChatReading/blob/main/skills/book.md)、可核对的分布、[点评统计与资深会员推荐率](https://github.com/Tencent/WeChatReading/blob/main/skills/review.md)，以及[我的整书评价](https://github.com/Tencent/WeChatReading/blob/main/skills/notes.md)的正文、星级、日期和读完状态。全站统计、我的整书评价与馆内原创短评分栏保存，手动修改或清空的栏目不再自动覆盖。只取全站汇总数字，跳过他人的正文和身份信息，以及明确标为私密或已删除的评价、章节想法和划线。有声专辑不调用电子书评价和笔记接口。

## 更新进度、同步和导出笔记

| 操作 | 结果 |
| --- | --- |
| 同步已有书 | 每批最多 3 本，更新微信藏书的阅读进度、状态、评价、划线和章节想法，保留公开范围与分享开关。 |
| 逐书同步结果 | 分项查看是否同步、数量、上次成功时间和失败原因。已同步 0 条表示读取成功。未同步或读取失败时不能据此判断微信中没有笔记。 |
| 只重试失败项 | 按书重试失败的项目。分页未取全时保留已有内容，整书评价超过 12000 字符也会保留原值。 |
| 更新进度 / 更新所有书的阅读进度和状态 | 仅更新单本或全部微信藏书的阅读状态与单本统计，保留手动固定的状态和暂停状态，不导入笔记。 |
| 账号阅读统计 | 仅馆主可见。默认同步本月数据，切换本周、今年或全部时间时刷新对应周期。每个周期保留最近一次成功的结果。参见[阅读统计](https://github.com/Tencent/WeChatReading/blob/main/skills/readdata.md)。 |

[阅读笔记](https://fxleyu-library-admin.fxleyu.workers.dev/#notes)按书分组，再按章节展示馆内笔记和已同步的微信划线、想法。最近有笔记的书排在前面，未关联的笔记单列在最后。可按来源、类型、书名或正文查找，查看馆内副本、调整分享范围或同步待处理的书。整书评价和单本统计在藏书中查看。

导出微信原始笔记时，点「查看与导出微信笔记」，勾选图书，再点「核对导出内容」。核对已读取的书数、笔记条数和书签数后，选择 Markdown 或 JSON，点「导出所选」。也可点「查看笔记 → 导出本书」。单本搜索只筛选显示内容，导出保留全书笔记。[划线、想法和点评](https://github.com/Tencent/WeChatReading/blob/main/skills/notes.md)按阅读顺序排列，含可用的章节、引用、日期和原文链接，书签仅计数。

某本未取全时会提示书名并停止下载。在同一窗口重试可复用已核对的书。关闭窗口会停止读取并清除临时记录。每次导出只下载一个文件，不修改馆内副本或公开书架。微信笔记 JSON 不能用于恢复书库。

## 备份与恢复

在[数据备份](https://fxleyu-library-admin.fxleyu.workers.dev/#backup)中选择要下载的文件。备份可能包含未公开的内容，未加密，请妥善保管并避免提交到仓库。

| 文件 | 范围 |
| --- | --- |
| 基础备份 JSON（`format: 1`） | 默认版本，保留藏书、馆内笔记、评价、来源标识、公开设置、已知的私密阅读提醒与删除标记。微信划线、章节想法和单本统计可在恢复后重新同步。 |
| 完整离线备份 JSON（`format: 2`） | 可选版本，额外保存馆内已有的微信划线、章节想法、单本统计和已记录的微信私密阅读标记。只随新增图书恢复这些副本。 |
| 馆内笔记 Markdown | 便于离线阅读，不用于恢复书库。 |

两版 JSON 备份均不包含登录信息、服务密钥、账号汇总统计或查询日志。恢复前先备份当前数据。在「从备份补回缺失记录」选择原文件，预览新增、重复、冲突和关联笔记，确认后合并。已有书目及其微信副本保持原样，重复笔记会跳过。标识指向多个版本、校验失败或找不到关联图书时会拒绝写入。旧版无校验值的基础备份仍可预览和恢复，完整备份必须通过校验。单次最多 5000 本书、5000 条馆内笔记和 20 MiB。恢复不会自动发布。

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

**多藏本升级先部署快照 Worker 和 Pages 代码，最后升级管理 Worker。** 升级前备份私库到仓库外。无需调整密钥或绑定。首次通过馆主验证并访问藏书时，管理端会在一次 D1 批处理中创建 `editions` 表、索引和触发器，把原藏本中的 ISBN 换为书目引用。书目表对 ISBN 强制唯一，原藏本 ID、链接和笔记不变。若旧 ISBN 校验失败，升级会停止。管理端接口和备份仍按藏本返回 ISBN，兼容已有文件。

公开快照每个 ISBN 只出现一次。其他公开载体放在该书目的 `copies` 数组中并沿用其 ISBN。只有同组至少两个藏本公开时才输出 `workSlug`，指向组内一个公开藏本。每个藏本的公开笔记和阅读统计仍在各自的 `notes` 中。旧版快照仍可读取。

回退到旧版管理端前，先确认公开版本兼容目标 Pages 和快照代码。如有必要，先在当前管理端恢复兼容的公开版本并确认 Pages 更新。暂停写入并导出私库到仓库外，再执行[私库回退脚本](migrations/rollback/0004_editions.sql)。确认 `unresolved` 为 0 后再切换旧版管理端，避免其读取不到 ISBN。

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

### 可选 · 确认发布后立即请求构建

默认沿用每小时的版本检查和手动构建。若希望在确认发布或回退时直接请求构建，为管理 Worker 单独配置 `GITHUB_DISPATCH_TOKEN` 机密。按 [GitHub 工作流触发接口](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event) 使用仅授权本仓库、具有 Actions 写入权限的细粒度令牌。管理服务只针对 `master` 上的 `pages.yml` 发出请求，不传书目或笔记。该权限也能操作其他工作流，请按需启用、限期并定期轮换。不要复用登录密钥。

构建请求失败不会撤销已提交的公开版本。请查看上线状态或 Actions 记录，无需再次发布。管理端在提交后每隔 15 秒检查一次，最多 8 次，之后可手动刷新。读取不到线上版本或无法匹配现有版本时，单本图书显示「线上待核实」。

## 5. 验收、发布与回滚

发布预览分别显示书目与笔记大小、新增封面的大小和批次。管理端在馆主确认后才创建发布库的 `publication_cover_stage` 暂存表。每批最多 1 MB 原图，单张超过 1 MB 的封面单独处理，单张仍限制在 2 MB 内。暂存封面无法通过快照接口访问。所有批次写完后，在同一个 D1 事务内核对书架版本和封面数量，保存上一版，再切换书目和封面。只需更新管理 Worker 和静态资源。

暂存失败可直接重试。若最终提交结果不明，请先刷新发布页，核对已提交版本再决定是否重试。中断遗留的暂存记录会在下次暂存时清理超过一小时的部分。若已启用 Workers Logs，可按 `library.release` 和页面排查码检索阶段、错误类别和批次数量。应用的这条错误日志不记录书名、笔记、图片、密钥或 D1 原始错误。

1. 未登录访问管理站首页应显示 GitHub 登录入口，访问 `/admin.js` 和 `/api/state` 应返回 401。匿名访问[快照清单](https://fxleyu-library-snapshot.fxleyu.workers.dev/release/manifest) 应返回 403。
2. 馆主登录后，进入「发布」先看逐书增改与撤下清单，再展开完整预览。对微信已设为私密的图书，选择下次撤下或单独确认保留。核对所选图书的阅读状态、封面、载体、评价、藏本位置、馆内关联笔记及开启公开的微信读书划线、章节想法和单本统计。未选择的书、未关联笔记和账号汇总统计不进入快照。关闭或删除已上线的内容后，须重新确认发布并等待 Pages 更新。
3. 要手动触发构建，在 [Actions](https://github.com/fxleyu/fxleyu.github.io/actions/workflows/pages.yml) 选择 `master` 并运行工作流，或在仓库执行 `gh workflow run pages.yml --ref master`。定时检查设在每小时第 17 分钟，版本未变时跳过。生产构建拉取最新快照并校验封面摘要，不会回写仓库中的样本。
4. 核对管理端「已提交版本」与 [线上版本](https://fxleyu.github.io/library/version.json)，再检查书架、详情和封面。快照失败时先查 Actions 的 snapshot 步骤及两端的发布库绑定。
5. 书目有误时在「发布 → 查看上一版」核对并恢复，再运行 Pages 工作流。恢复上一版可能重新公开后来已关闭或删除的内容，请先核对该版预览。Worker 代码有误时在 Cloudflare 的部署记录中回滚对应服务。代码回滚不会恢复 D1 数据，书目下架也不会删除已经提交到 Git 历史的公开样本。
