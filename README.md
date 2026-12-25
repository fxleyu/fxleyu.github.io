# fxleyu.github.io

这是我的[个人博客](https://fxleyu.github.io/)，记录技术学习、读书和生活。

## 基础组件

页面由项目自己的 Jekyll 模板、原生 CSS 和 JavaScript 组成。阅读文章和查看留言无需前端框架，写留言时按需加载 Utterances。静态资源使用 [esbuild](https://esbuild.github.io/) 编译和压缩，npm 只有这一个直接开发依赖。

项目使用以下工具链，本地开发与 GitHub Actions 共用版本声明和锁文件：

| 组件 | 版本 | 版本来源 |
| --- | --- | --- |
| [Ruby](https://www.ruby-lang.org/en/downloads/) | 4.0.6 | `.ruby-version`，由 `Gemfile` 校验 |
| [Node.js](https://nodejs.org/en/about/previous-releases) | 26.8.1 | `.node-version` |
| [npm](https://www.npmjs.com/package/npm) | 12.0.2 | `package.json` 的 `packageManager` |
| [Bundler](https://rubygems.org/gems/bundler) | 4.0.20 | `Gemfile.lock` 的 `BUNDLED WITH` |
| [Jekyll](https://jekyllrb.com/docs/) | 4.4.1 | `Gemfile` 与 `Gemfile.lock` |
| [esbuild](https://github.com/evanw/esbuild/releases) | 0.28.2 | `package-lock.json` |

Liquid、Rouge 等间接依赖遵循 Jekyll 支持的版本范围，并由 `Gemfile.lock` 锁定。资源构建工具和内容引擎可以分别升级；升级时同步更新版本声明、锁文件及生成资源，并检查历史文章的渲染与地址。

站点通过自定义 GitHub Actions 构建并发布，以使用项目声明的 Jekyll 版本。[GitHub Pages 默认构建环境](https://pages.github.com/versions/)不会自动跟随 `Gemfile` 升级到 Jekyll 4。

## 安装与运行

先在项目目录启用 `.ruby-version` 和 `.node-version` 指定的版本。推荐使用已有的 Ruby／Node.js 版本管理器；例如已安装并初始化 `rbenv`（含 `ruby-build`）和 `nvm` 时：

```sh
rbenv install -s "$(cat .ruby-version)"
rbenv shell "$(cat .ruby-version)"
nvm install "$(cat .node-version)"
nvm use "$(cat .node-version)"
```

已通过其他版本管理器或独立安装启用相同版本，可直接继续。不要用 macOS 自带的 Ruby 2.6 运行本项目，也无需替换系统 Ruby 或使用 `sudo`。

在选定的 Ruby／Node.js 环境中安装项目依赖：

```sh
ruby --version
node --version
npm install --global npm@12.0.2
gem install bundler --version 4.0.20 --no-document
npm ci
bundle _4.0.20_ config set --local path vendor/bundle
bundle _4.0.20_ install
```

`npm` 和 Bundler 安装到当前版本管理器选择的运行时中，项目 Ruby 依赖安装到 `vendor/bundle/`。每次开启新终端后，先确认已启用对应的 Ruby 和 Node.js 版本，再运行项目命令。首次安装成功后保留锁文件，日常安装使用 `npm ci` 与 `bundle install`。

macOS 从源码安装 Ruby 时，如果原生依赖编译失败且 `ruby -rrbconfig -e 'puts RbConfig::CONFIG["CXX"]'` 输出 `false`，需要先修正 Ruby 的 C++ 编译器配置。已安装 Command Line Tools 的环境可在重新安装 Ruby 时指定 SDK 头文件：

```sh
CXX=clang++ CXXFLAGS="-isystem $(xcrun --show-sdk-path)/usr/include/c++/v1" rbenv install "$(cat .ruby-version)"
```

常用命令：

```sh
npm run build          # 编译 CSS / JS，然后生成完整 _site/
npm run build:assets   # 只编译 CSS / JS，修改前端时可单独运行
npm run build:posts    # 同步文章包中的配图到发布目录
npm start              # 编译资源后启动 http://127.0.0.1:4000
npm run dev            # 同时监听 CSS / JS 和 Jekyll 内容变更
npm run check          # 验证构建行为，并核对提交的资源产物是否与源码一致
```

`npm start` 监听文章和模板变更；持续修改 CSS / JS 时使用 `npm run dev`。停止预览按 `Ctrl+C`，脚本会一并停止资源监听器、Jekyll 及其子进程。需要改端口可运行 `npm run dev -- --port 4001`。

## 目录与迭代方式

| 内容 | 路径 |
| --- | --- |
| 页面模板 | `_layouts/`、`_includes/` |
| 样式源码 | `assets/css/site.css` |
| 交互源码 | `assets/js/` |
| 提交的资源产物 | `assets/dist/` |
| 资源与站点构建脚本 | `scripts/assets.mjs`、`scripts/site.mjs` |
| 文章与配图源文件 | `_posts/年份/日期-文章标识/` |
| 自动生成的文章配图 | `assets/posts/年份/日期-文章标识/images/` |
| 新文章与配图同步脚本 | `scripts/posts.mjs` |
| 离线缓存入口 | `sw.js` |

修改源码后运行 `npm run build` 和 `npm run check`。`assets/dist/` 中的七个压缩资源与源码一同提交。CI 会先校验这些产物与源码一致，再构建站点。脚本只监听资源输入，输出内容未变时不重写文件，避免生成文件触发循环重建。`sw.js` 保持根路径，随 Jekyll 原样复制。

请保留文章 front matter、现有时区及 `permalink: pretty` 的地址语义，检查52篇历史文章和 `/page2/` 的链接兼容后再调整相关配置。构建目录 `_site/` 与本地依赖不会提交。

## 个人图书馆

浏览 `/library/` 可按状态和类别筛选公开书目。每个版本都有独立的 `/library/b/<slug>/` 详情，关闭 JavaScript 后仍能浏览全部书目和文章链接。页面在本机匹配搜索词，浏览器后退会保留条件。独立书目索引不修改博客原有的文章搜索。

- [Cloudflare 部署与回滚](cloudflare/library/README.md) 包含馆主管理、图像识别、快照服务、D1 迁移和密钥配置。推送到 GitHub 只触发 Pages 流程。Worker 需单独部署。
- 本地构建和 PR 使用 `_data/library.json`。生产构建从已核验的公开快照生成 `/library/catalog.json` 和 `/library/version.json`。书目顺序即默认收录顺序，已发布的 slug 需要保持稳定。不要把私人记录、照片或凭据放在这个仓库中。
- 在[微信读书管理页](https://fxleyu-library-admin.fxleyu.workers.dev/#weread)勾选图书导入。普通新书默认列入下次公开发布，私密阅读的新书仅自己可见。重新勾选旧书可补全资料，也可选择将它们列入下次发布。
- 查书优先使用微信读书和豆瓣。导入时补充书目和豆瓣评分，默认同步电子书的微信读书评分、点评统计和馆主整书评价。确认发布后，读者可以在图书详情页看到这些评价。
- 从微信书架导入时，**划线、章节想法和单本阅读统计默认随书公开**。统计包括可用的进度、时长和上次阅读时间。旧书需重新勾选导入。导入时可分别关闭这三项，关闭后仍在私库同步，再次导入会保留已关闭的设置。
- 在「我的藏书 → 编辑」可逐本调整这三项，也可逐条删除划线和想法，或删除本书统计。删除只影响图书馆副本。若已上线，请重新确认发布，待 Pages 更新后再核对详情页。
- 在「笔记」展开书名，按章节查看馆内笔记和微信读书划线、想法。可按来源筛选，点「定位」跳到藏书中的对应条目。
- 在「微信读书 → 读取笔记本」导出 Markdown 或 JSON，文件只下载到本机。单独导出笔记不会改变书库或发布范围。
- 在管理端「发布」中核对预览后再「确认发布」。所选图书的书目信息、阅读状态、封面、载体、评价、藏本位置、全部馆内关联笔记及开启公开的微信读书内容都会公开。位置、评价和笔记可被搜索。未列入发布的书、未关联的笔记和微信读书账号的汇总统计不进入公开快照。
- GitHub Actions 在 `master` 推送、手动运行或定时检查发现新版本时部署。核对管理端已提交版本与 [线上版本](https://fxleyu.github.io/library/version.json) 可判断同步进度。仓库样本不会随发布改写。
- 快照服务通过 Actions OIDC 提供已发布的书目和图片。站内书封沿用 `/img/library/`。上传的缩略图和受支持的书封随快照同步到 `/library/covers/<SHA-256>.<jpg|png|webp>`。仓库保留一份已公开书目和对应封面，供本地和 PR 构建。生产构建只输出当前快照引用的下载封面。拉取和构建后均校验文件，缺失或内容不符会中止部署，线上保留上个版本。
- `_plugins/library.rb` 校验公开字段、链接和唯一标识，生成静态详情页。评分必须同时提供豆瓣图书条目和核对日期，缺失用 `null`。旧版快照仍保留原有状态文案，新版与馆主端一致。
- [旧版测试样本](scripts/fixtures/library-legacy.json) 来自 [2019 年的藏书记录](/_posts/2019/2019-07-11-the-private-library/2019-07-11-the-private-library.md)。保留原文的“未读”和“挂起”，《软技能》状态未确认。作者、出版信息与评分按书目所链豆瓣条目网页快照整理，日期表示核对日。原文的个人评分不会写入豆瓣分数。《TCP/IP 协议族》的作者另经[清华大学出版社](https://www.tup.com.cn/booksCenter/book_01987001.html)核对。
- 《好学的 C++》和《Spring 入门经典》的参考版本分别见[图灵图书目录](https://www.ituring.com.cn/html/office/book/%E5%9B%BE%E7%81%B5%E5%9B%BE%E4%B9%A6%E7%9B%AE%E5%BD%95.pdf#page=31)和[天珑书目](https://www.tenlong.com.tw/products/9787302412489?list_name=sp)。两本书尚待确认藏书版次，故将参考 ISBN 留在说明中，避免自动合并。
- 修改模板后运行 `npm run build` 并检查 `_site/library/`。交互、排序、索引一致性和离线缓存边界由 `npm run check` 覆盖。

## 只用一个 Markdown 文件新增内容

- **新增文章**。在 `_posts/` 下添加 `YYYY-MM-DD-slug.md`，文件头写 `layout: post` 和 `title`。日期默认取自文件名。构建后按时间进入文章列表、归档、搜索索引和 RSS。需要配图时可继续用下面的文章包。
- **新增独立栏目**。例如在项目根目录新建 `notes.md`，内容如下。构建后生成 `/notes/`，导航会按文件名排序，在「归档」和「关于」之间显示栏目标题。独立栏目与文章列表分开。

```md
---
layout: page
title: 随笔
---

这里写正文。
```

两种方式都不用修改 `_config.yml`、`_data/reading.yml` 或导航模板。「关于」和「自画像」继续共用一个导航入口。

## 页面样式与阅读主题

站点使用系统字体和本地 SVG 插图。首页的读书猫和三张精选插图放在 `img/` 下，精选按展示顺序循环使用插图，文章无需指定封面。

`assets/css/reading.css` 与 `apple.css` 定义色彩、字体和正文样式，`navigation.css` 定义导航与页脚，`home.css` 定义首页，`interior.css` 定义文章、归档、搜索、个人信息及状态页面。样式统一由 `site.css` 导入并编译。

文章目录在宽屏右侧随正文滚动，1280px 以下回到正文前方并默认折叠；没有有效章节标题时使用单栏。关闭 JavaScript 后仍能阅读完整正文、浏览归档和使用个人信息页签。

关于页职业时间线来自 `about.md` 开头的 `careers`，由 `_includes/career-timeline.html` 渲染。个人页分节使用 `markdown="1"`，保留显式标题 ID 以兼容已有章节链接；社交账号继续在 `_config.yml` 中配置。

首页展示三篇精选和最近八篇文章，完整时间线在归档页，历史 `/page2/` 地址继续可用。编辑 `_data/reading.yml` 的 `featured` 可更换精选文章及摘要；使用文章的发布 URL，避免按源文件日期猜测地址。

精选条目可用 `display_title` 和 `display_emphasis` 设置卡片标题与重点词；不设置时使用原文章标题。日期、文章数、年份范围和分页均从 Jekyll 数据生成。

`topics` 定义技术、阅读、生活三个主题：先匹配标签，再由明确的 `urls` 覆盖，未匹配文章归入技术。归档使用 `?topic=`，历史 `?tag=` 链接继续兼容。主题只是阅读入口，不修改文章原标签。

独立搜索页支持标题、标签及全文；结果展示命中片段并突出关键词。搜索索引由 Jekyll 生成，更新文章后重新构建即可。目录定位、代码复制、原图链接和响应式表格由原生 JavaScript 渐进增强。

## 文章留言

文章末尾的留言区接近可视区域时才读取公开 GitHub Issues。访问 `#comments` 时会立即加载。原生列表按纯文本显示，每页最多 30 条回复，点击日期可查看 GitHub 原文。加载失败可刷新或通过备用链接打开讨论。

- `_config.yml` 的 `comments.enabled` 和 `comments.repository` 控制全站开关及仓库。单篇文章可在 front matter 中设置 `comments: false` 或用 `comment_issue: 221` 指定讨论编号。修改已有讨论的文章地址前，先绑定原编号。
- 未指定编号时，按发布路径去掉开头的 `/` 后精确匹配 Issue 标题，保留大小写和末尾的 `/`。读者创建的 Issue 正文计作首条留言，Utterances 机器人的文章说明不计入。若有多个同名讨论，请在文章中明确指定编号。
- 点击「写留言」后，原位加载 [Utterances](https://utteranc.es/) 官方编辑器。首次使用需授权 GitHub，回到原文后自动打开编辑器。发言使用读者本人的账号，仓库需安装 Utterances 应用并开启 Issues。新讨论由该应用在首次发表时创建，进入 GitHub 搜索结果可能稍有延迟。
- 编辑器打开期间暂时隐藏原生列表。点击「返回列表」会刷新留言，同页再次打开复用已有编辑器。关闭 JavaScript 时保留 GitHub 讨论链接。授权回调不进入离线缓存，也不加载统计脚本。不要把 GitHub 密钥写入页面或站点配置。

## 写文章与管理配图

历史文章和带配图的文章按年份存放，每个文章包的文件夹名与文章文件名（不含 `.md`）一致。Markdown 与 `images/` 一起移动、备份，共享头像等站点图片继续放在 `img/` 下。

```text
_posts/
  2020/
    2020-05-16-learn-clean-architecture/
      2020-05-16-learn-clean-architecture.md
      images/
        ca.png
```

创建文章（最后的日期可省略，默认本机当天）：

```sh
npm run new:post -- learning-java "学习 Java" 2026-09-08
```

在新文章的 `images/` 放入图片，Markdown 使用相对地址，编辑器可直接预览：

```md
![架构示意图](images/architecture.png)
```

文章配图只编辑 `_posts/` 中的源文件。`npm run build` 会把配图同步到 `assets/posts/`，`npm start` 和 `npm run dev` 会监听配图新增、修改及删除。输出内容未变不会重写，删除源图会清理对应产物；生成文件不要手工修改。`npm run check` 会检测未同步的图片。

Jekyll 原生递归读取 `_posts/` 子目录，配置中的 `_posts/**/images/**` 排除规则防止它把日期目录下的源图片误识别为文章。图片产物与 `assets/dist/` 一样随源码提交，由 CI 校验并随站点发布，无需自定义 Jekyll 插件。共享正文模板将相对图片地址转换为站点地址，RSS 使用完整绝对地址，支持 `baseurl`。四个历史 `/img/2019-05/`、`/img/2020-05/` 图片地址由脚本生成兼容副本，保留已订阅 RSS 和旧链接。

配图来源、文件 SHA-256 和待补外链见 [图片迁移记录](docs/image-migration.json)。

升级 esbuild 时先查询版本，再更新和验证：

```sh
npm view esbuild version
npm install --save-dev esbuild@latest
npm install-scripts approve esbuild
npm run build
npm run check
```

npm 12 使用 `allowScripts` 管理依赖安装脚本。本项目仅允许锁定版本的 esbuild 安装脚本；升级 esbuild 时同步更新该版本条目。

## 访问统计

公开站点同时使用 Cloudflare Web Analytics 和百度统计。仅 `JEKYLL_ENV=production` 构建输出统计代码，且浏览器域名必须与 `site.url` 一致。本地预览和独立部署的图书馆管理端不加载这些脚本。

### Cloudflare Web Analytics

登录 [Cloudflare 控制台](https://dash.cloudflare.com/)，进入「Web Analytics」，选择 `fxleyu.github.io` 查看访问量和页面性能。公共布局在 `</body>` 前加载一次统计脚本，覆盖博客文章、公开书架和图书详情。打开线上页面后，可在浏览器网络面板检查 `beacon.min.js` 加载和 `/cdn-cgi/rum` 上报请求。

`_config.yml` 中的 `cloudflare_analytics_token` 是随网页公开的站点标识，留空即可关闭 Cloudflare 统计。不要在这里填写 Cloudflare API 令牌或其他服务密钥。

### 百度统计

访问数据在[百度统计](https://tongji.baidu.com/)查看。登录后选择「风雪乐雨的博客 / fxleyu.github.io」，站点编号为 `23517469`。该站点于 2026-09-10 重新创建，从新代码上线后开始累计，旧统计 ID 的历史数据不会自动迁入。

- 「网站概况 / 趋势分析」：浏览量（PV）、访客数（UV）及变化趋势。
- 「实时访客」：检查近期访问是否进入统计。
- 「全部来源」：搜索引擎、外部链接及直接访问。
- 「受访页面」：各篇文章的访问情况。

公共页头每页加载一次百度统计。将 `_config.yml` 中的 `baidu_analytics` 留空即可关闭百度统计。

部署后可在「使用设置 → 代码安装检查」检查首页。新代码的报告可能需要约 20 分钟更新，以百度统计后台提示为准。

## GitHub Pages 部署

工作流位于 [`.github/workflows/pages.yml`](.github/workflows/pages.yml)。仓库 **Settings → Pages → Build and deployment → Source** 应设为 **GitHub Actions**。

推送 `master`、向 `master` 发起 Pull Request 或手动运行工作流时，构建任务会：

1. 根据 `.node-version`、`.ruby-version` 和 `packageManager` 准备工具链，使用 `Gemfile.lock` 指定的 Bundler。
2. 执行 `npm ci`；Ruby 安装步骤通过 `bundler-cache` 按锁文件执行 `bundle install`。
3. 执行 `npm run check`，检查行为测试、压缩资源与文章配图是否同步。
4. 在 `JEKYLL_ENV=production` 下执行 `npm run build`，生成 `_site/`。
5. 对 `master` 的非 Pull Request 运行上传 `_site/`，由依赖构建任务的部署任务发布到 GitHub Pages。

Pull Request 只验证构建，不发布。`_site/` 作为 Actions 产物上传，不提交到仓库；`assets/dist/` 和生成的文章配图仍需提交。修改前端或升级 esbuild 后，先在本地重新生成产物，再提交源码和产物，避免 CI 在校验阶段因资源不同步而失败。部署状态可在仓库 Actions 的 **Build and deploy Pages** 运行记录与 `github-pages` 环境中查看。

## 离线阅读

Service Worker 仅处理同源 GET 请求。在线时优先获取当前页面与资源，断网后读取本版本缓存；未访问过的文章显示离线提示页。修改页面外壳或预缓存资源时，同步更新 `sw.js` 的缓存版本及资源清单。新版本成功安装后才接管页面并清理旧版本缓存。
