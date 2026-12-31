# 刷题鸭 · 改代码前必读

## 交付形态与红线

- 主交付 = 单文件 `index.html`（CSS/JS 全内联，无构建，双击即用）。桌面版 = `chrome --app=<百分号编码 file URL>` + 快捷方式，用 `node tools/build-desktop.js` 同步。
- **不出网**：数据全存 localStorage（主 key `shuati_duck_v1`），6 槽：`shuati_duck_v1` / `_bak` / `_snaps` / `_origin` / `_aikey` / `_wf`（错题筛选，故意不进主存档）。
- **出题双路线并存**：有 Key「一键生成」，没 Key「提示词 + 粘贴 JSON」。删任一条都违背用户选择。
- 线上 `https://shuati-duck.app.workbuddy.host/`，发布源 `.publish/`（绝不写真 Key），`sw.js` 改则 `CACHE` 版本 +1（当前 `shuati-duck-v24`；线上 + ECS + 分享包 + 本地 / 桌面版均 v18.44；分享包 `分享包/刷题鸭_分享版_v18.44/` + `.zip`）。**重部署 / 重出分享包前须征得 HP 同意**。

## 改代码必守

- `load()` 是白名单逐行搬运：给 `S` 加顶层字段**必须在 `load()` 补一行**，否则刷新即丢。`makeBank()` 必须传 `keepId`，否则 `activeBank` 漂回第一个库。
- **`applyBackupObject()` 重置 `S` 时也要补新字段默认值**（v18.19 踩坑）：它把 S 重置成精简对象后再 `load()`，而 `load()` 只在备份里带该字段时才覆盖；少了默认值，恢复老备份后 `shuffleOpts` 变 undefined → 选项乱序静默失效。
- 手机端数据通路（HP 2026-12-24 选定 PWA，先自己考前用）：电脑「⬇ 导出备份 JSON」→ 微信发给自己 → 手机「⬆ 导入题库」或「📋 粘贴备份内容」自动识别为恢复备份；默认覆盖式（会替换手机上已有存档，恢复前自动留 `_bak` 快照），v18.20 起先过 `confirmBackupRestore()` 二次确认，v18.21 起可选「🔀 合并留进度」保留手机上已刷的错题/掌握度进度。
- `normQ()` 是题目字段白名单：新增题目字段必须补这里。
- `save()` 写 `S.savedAt`，启动那次除外（`booting`）；**空存档绝不覆盖好备份**（写 `_bak` 前 `countQs(prev)>0`）。
- `maybeDailyBak()` 必须在 `save()` 序列化之前，否则 day 落不进这次写入 → 重复下载；触屏跳过。
- `APP_VER` + `APP_VER_LOG` 每轮 +1 并更新说明（有单测盯着）。
- 顶部提示条一律走 `refreshTopbars()` 定高；写死 padding 会盖内容。
- z-index：TabBar 120 < .mask 130 < 提示条 300~302 < `#modal-root` 320 < toast 330 < splash 400。
- 视图激活类是 **`.view.on`**（不是 `.active`）。空存档条 `#fresh-warn`，切位置条 `#origin-warn`。
- emoji 小图标带 VS16（`🗑️` 不是 `🗑`），否则退化成竖线。

## 数据模型

```
Question = { id, type, stem, options[], answer, explanation, tags[], difficulty, source,
             needAnswer, star, bad, cat?, lastErr?, st:{seen,ok,no,last},
             wrong:{level,nextAt,cnt,last}, rev:{level,nextAt}, cause:'A'|'B'|'C'|'',
             km:{lv,streak,last} }
Bank  = { id, name, cat, created, questions[] }   // cat 是题库属性，题目上不存在
State = { banks[], activeBank, ai{}, log{}, theme, sources[], sync, examLog[]（≤30）,
          shuffleOpts, practice, ... }
```
- `type` ∈ `single|multiple|judge|blank|essay`；`INTERVALS=[1,2,4,7,15,30]`。
- `wrong` 与 `rev` 互斥，只由 `record()` 调度；答错撤销 rev。
- 错题取数两套：`wrongQs/dueQs/revQs/dueRevQs`（全局，喂统计）vs `wWrongQs/wDueQs/…`（跟筛选，喂视图/重练/打印）。
- 选项乱序（v18.17）：会话层 `P.disp` 存展示映射，`record()` 仍收 canonical 题；不要把展示字母写回题库。
- 模考口径：客观题交卷即判分；简答进 `P.selfs` 不判分，`rateExamEssay()` 点了才 `record()`；正确率分母 = `total - selfs.length`。交卷一律走 `askSubmitExam()`；`finishExam` 判分必须写回 `P.results[i].ok`。

## 验证方式

- 主单测 `node tests/unit.js`（vm + DOM stub，取最长内联 script）。常见坑：`let/const` 不挂 globalThis 需桥接；`await setTimeout` 在沙箱永不 resolve；`boot({})` 空存档会塞 8 道示例题；toast 读 `document._elements`。
- **单测测不到 HTML 结构**：多写一个 `</div>` 会把 section 提前闭合，单测全绿但页面像白板。改大块 HTML 必看实机截图，并检查 `tests/unit.js` 的「关键容器在正确的页里」一组。
- 真浏览器 e2e 用 playwright-core + 本机 Chrome（`--app=<编码 file URL>`、独立 `--user-data-dir`、CDP `connectOverCDP`），脚本在 `.workbuddy/tmp/`。通用坑：先点 `#nav button[data-view=…]`；播种 `apiSetupSeen/autoBakTipSeen/touchTipSeen:true`；弹窗前清 `#modal-root`；`element not stable` 先采 rect 再 `{force:true}`；**别用 `taskkill /F` 关 Chrome**，用 CDP `browser.close()` 优雅关闭。
- 工具路径：node 22.23.4；python `C:/Users/HP/.workbuddy/binaries/python/envs/default/Scripts/python.exe`；Chrome `C:/Program Files/Google/Chrome/Application/chrome.exe`；playwright-core 在 `C:/Users/HP/.workbuddy/binaries/node/workspace/node_modules`。
- e2e 里随机乱序（`buildList`/`startExam` 的 `order:'random'`）会打乱题目顺序，**别写死 `P.list[0]` 是哪道题**；选项字母也要用 `dispOf()` 换算，别硬编码「点 B 就是正确答案」。
- 分享包 `node tools/build-share.js`（白名单 9 文件，SOP 版本号自动刷）；zip 用 python zipfile 保证 UTF-8 文件名标志且带顶层文件夹；**绝不打整个根**（根里有 apikey、找回的题库）。打包用 `.workbuddy/tmp/zip-share.py <ver>`（传版本号，**别手滑传上一版**，否则 `share-pkg-e2e` 挑到旧 zip 还会假绿）；`share-pkg-e2e.js` 会自动挑版本最大的 zip 并按包内 `APP_VER` 断言（版本比大小按 `.` 分段转数字），**别再写死 `v18.xx` 或 `/^18\.1[34]$/`**；上线后直接跑它验分享包。
- 上线核验固定姿势：先 `curl -c/-b cookie "…/?sharecode=IHSDFXOMZA"` 存 cookie（根路径直连 403），再从同一 cookie 取 `sw.js` 的 `CACHE`；顺带 `grep -c "function explainDispText"` 之类确认新代码真的上了线，别只看版本号。
- **共享题库包（v18.29，HP 有阿里云 ECS，用于把题库发给别人按科目刷）**：`buildSharePack()` 输出顶层 `cats`（`{sharepack:1,v,exportedAt,cats:[{cat,banks:[{name,questions}]}]}`），**绝不能用顶层 `banks`**——`parseBankFile` 见 `banks` 就当备份，会弹「清空全部题库」覆盖确认；`cats[].banks` 是嵌套的，安全。题目过 `cleanShareQ` 白名单 `SHARE_Q_KEYS`，剔掉 `ai.key` / `st` / `wrong` / `rev` / `cause` / `km` / `star` / `bad` / `id`（id 让对方导入时生成新 uid）。拉取 `pullSharePack()` 校验 `sharepack===1` 且只许 `http(s)`，按科目勾选后经 `sharePackToItems()` 造虚拟文件喂 `importBankFiles()` 复用按题干去重与分类；地址记在独立槽 `shuati_duck_v1_shareurl`，不进 S。ECS 上 Nginx 静态托管 `.publish/` + `banks.json` 并加 `Access-Control-Allow-Origin: *`；以后更新题库只替换 `banks.json`，对方刷新即新。`v1829-e2e.js` 用本地 HTTP 服务模拟 ECS 跑全链路（Playwright `waitForEvent('download')` 捕获导出，别靠 CDP 下载路径轮询）。
- **ECS 云端管理台（v18.30，实际部署替代了上面的 Nginx 方案）**：HP 的轻量服务器 `8.134.124.138` 装了飞牛 NAS（fnOS），80 端口被 fnOS nginx 占着并 302 到 5666，**绝不能动 80/default_server**；改用 **8088 独立端口** + Python 标准库静态服务（`.workbuddy/tmp/shuati_server.py` → `/var/www/shuati-duck/server.py`，systemd `shuati-duck.service`，`User=www-data`，目录属主必须是 www-data 才能写）。用户名 `admin`（非 root，sudo 须同密码），云侧防火墙 TCP 8088 已放行。服务端提供 `/admin.html` 与 `/api/login|upload|config|status`（SHA-256 口令 + 内存 token，禁止 GET `/config.json`）；上传后原子写 `banks.json` 并按勾选科目生成 `public-banks.json` + `manifest.json`（未开放科目根本不下发到学员端）。刷题鸭 `autoDiscoverShare()` 只在 http(s) 下探测同源 `manifest.json`，`SHARE_SEEN_KEY` 签名去重，默认弹窗一键确认（管理台可切全自动）。部署脚本 `.workbuddy/tmp/aliyun_deploy.py`、上传题库 `aliyun_upload_banks.py`，e2e `.workbuddy/tmp/v1830-e2e.js`（12/12）。**改服务端后必须重启 systemd 服务**；**改根 `index.html` 后记得先 `cp` 到 `.publish/` 再跑 `aliyun_deploy.py`**（它上传的是 `.publish/`）。口令不写进任何入库文件/日志。
- **云端上传兼容与合并模式（v18.36 补丁，仅 admin.html + server.py，客户端未改）**：`to_sharepack` 两头一致，除共享包/备份/单题库/题数组外，增认**原生分类题库** `{name, cats:[{cat, questions}]}`（工作区 22 份题库都是这格式；顶层 `name` 当科目、缺省用文件名，每个 `cat` 当一个章节题库）及无 name 的 `{cats}`、`{data}`。`POST /api/upload?mode=merge|replace`：**管理台默认 merge**——同名科目覆盖、其他科目保留、默认分享的索引勾选按科目名保留（原本全开放则仍全开放）；replace 才整包替换并全开放；覆盖前旧库存 `banks.prev.json`（GET 返回 forbidden）。上传响应带 `added/updated/ncat/totalAll`（`manifest` 仍是默认分享口径，别拿它报全量题数）。e2e `v1837-e2e.js`（真 4 份医学 JSON 直传，本地副本 12/12）、`v1836-e2e.js` 需先点 replace 单选再上传备份格式；本地服务副本 `srvtest/api-test.py` 42 项。
- **GitHub 公开仓库（2026-12-29）**：`https://github.com/chujianlee/shuati-duck`（公开，default branch `main`，172 提交 / 69 文件，历史无 Key 与私人题库）。**HP 已授权长期自动推送**：每轮闭环提交并回填哈希后直接 `git push origin main`，不再逐次询问；推送前扫敏感文件，push 失败如实报告。本机 github.com 直连不通但 Clash Verge 本地代理 `127.0.0.1:7897` 可用：`git config --local http.proxy http://127.0.0.1:7897`；凭据走系统 `credential.helper=manager`（GCM），`printf 'protocol=https\nhost=github.com\n\n' | GCM_HTTP_PROXY=http://127.0.0.1:7897 git credential fill` 触发浏览器 OAuth，授权后 `git push -u origin main` 即可；创建仓库/设 topics 走直连可达的 `api.github.com`（Bearer token 从 `git credential fill` 的 password 字段现取，绝不入库或日志）。README 里「统计页 / 多设备同步」等描述早于 v18.38 减法，尚未同步刷新。
- **云端多分享链接 + 多格式上传（v18.36）**：`config.json` 加 `shares:[{id,name,cats:[科目名],autoLoad,loadMode,updatedAt}]`，新 API `POST /api/shares/save`、`/api/shares/delete`（都要 token）；学员链接 = `/?s=<id>`，客户端 `shareIdFromUrl()` 取出后拼到 `fetch('manifest.json' + sq)` / `fetch('public-banks.json' + sq)`，服务端按 id 截取对应科目（未选科目绝不下发），manifest 带 `shareId/shareName`，弹窗显示「来自分享：<名称>」；`SHARE_SEEN_KEY` 签名 = `sid|updatedAt|total`。`pick_cats(cats, names)` 必须同时认 **索引（默认分享的 `selected` 是 `[0,1,2,3]`）和科目名（自定义分享）**——v18.36 曾因只认科目名导致默认 manifest 0 题。`to_sharepack()` 归一化 共享包 / 备份(`banks`，同 `cat` 合并) / 单题库(`questions`+`name`) / 纯题数组，`cleanQ` 只留题目本体。管理台 `openShareEditor` 打开编辑框必须 `style.display='block'`（CSS `.edit-box{display:none}` 会盖掉 `''`）。本地验证用 `.workbuddy/tmp/srvtest/`（服务副本改 ROOT/PORT=18088，`api-test.py` 29 项，`v1836-e2e.js` 14 项）——注意同时改 `srvtest` 里的 `server.py`/`admin.html`/`index.html` 副本；本地测试会改 `srvtest/banks.json`，重跑前从 `banks-backup-2026-12-29.json` 拷回并删 `config.json`/`manifest.json`/`public-banks.json`。
- **网站下载本地客户端（v18.31）**：首页 `#client-card` 默认 `display:none`，由 `applyClientCard(man)` 读 `manifest.client` 控制显隐与版本（不受 `autoLoad`/`seen` 影响，`autoDiscoverShare` 读到 manifest 即调用）；服务端 `rebuild_public()` 在 `client.zip` 存在时输出 `client:{url, name, version, size}`，版本从 `index.html` 的 `APP_VER` 正则读取，且 `GET /manifest.json` 时实时重建（覆盖 `client.zip` 无需重启）。`aliyun_deploy.py` 自动把 `分享包/` 下版本最高的 zip 上传为 `/client.zip`。**出包顺序**：`build-desktop.js` → `build-share.js`（它读 `桌面版/刷题鸭.html` 的版本）→ `zip-share.py <ver>` → `cp index.html .publish/index.html` → `aliyun_deploy.py`。e2e `.workbuddy/tmp/v1831-e2e.js`（8/8）；坑：首页 2.8s 后会弹「发现云端共享题库」遮住下载按钮，e2e 点下载前先清 `#modal-root`；Python stdout 在 Windows 带 `\r\n`，split 要用 `/\r?\n/`。

## Git 与工程化

- 本地仓库**已存在**（`main`，纯本地无 remote），**不要重复 `git init`**。
- `.gitignore` 原本整块忽略 `.workbuddy/`，已于 v-工程化加例外：放行 `.workbuddy/memory/DEV_PROGRESS.md` 与 `.workbuddy/skills/`（含项目级 skill），继续忽略 `.workbuddy/tmp/` 与当日日志/MEMORY.md。新增需入库的项目级资产时记得同样加例外。
- 提交只 `git add <具体文件>`，**不要 `git add -A`**（根目录有大量用户自有题库/讲义/备份文件）。
- `git add` 遇到部分路径被忽略会返回 1，但**未被忽略的路径仍会进暂存区**；遇到忽略报错先改 `.gitignore` 或显式排除，别以为什么都没暂存。

## 高频踩坑

- `parseFloat` 比版本会炸（18.10 → 18.1 < 18.9），比版本一律按 `.` 分段转数字。
- `class="exbars"` 会被 `/class="exbar/` 命中，数柱子用 `/class="exbar[ "]/`。
- 改中文 `.txt` 别用 Python text-mode 重写（会把 CRLF 折成 LF），用 `rb/wb` + 显式 `\r\n`。
- `.bat` 必须 ASCII + CRLF + 无 BOM；`.ps1` 必须 UTF-8 带 BOM。
- 解析结构化（v18.18）：`explainHTML` 分号切分**别加长度阈值**；`explainKeys` 过滤 `→` 推导式；`explainHooks` 先 `mdPlain` 剥 `**` 再匹配。
- 恢复备份（v18.19/v18.20/v18.21）：`applyBackupObject()` 重置 `S` 必须补 `shuffleOpts: true` 等新偏好默认值；**所有覆盖式恢复入口**都要过 `confirmBackupRestore()`（粘贴题库/拖入备份/`#restore-file`/`#btn-paste-restore`），「🛟 找回数据」本身已有确认不重复弹。三选一出口：`'overwrite' | 'merge' | 'cancel'`；合并走 `applyBackupMerge()`（内容听备份、进度取并集）。
- 合并题记录两个坑：① `const wa = a.wrong || {}` 之后不能用 `wa || wb` 判有无错题（恒真，会造空 `wrong` 灌满错题本），要先 `hasWrong = !!(a.wrong || b.wrong)`；② `wrong` 与 `rev` 互斥，有 `wrong` 时不并进另一边的 `rev`。
- `modal()` 的 `onOk` 里再开新弹窗（如「粘贴备份 → 覆盖确认」）时，靠 `root.innerHTML === before` 判断才不会把新弹窗顺手关掉；DOM stub 的 querySelector 按 selector 缓存，复用 `$('[data-ok]', root)` 重绑 `onclick` 即可测两步弹窗。
- `<input type=file>` 的 `e.target.value = ''` 务必放 `finally`，否则用户点「先不覆盖」后重选同一个文件不触发 `onchange`。
- 手机端路线（HP 2026-12-24）：先自己考前用 → PWA + 备份导入/粘贴恢复；暂不做小程序/原生 APP、不买服务器、不注册账号。`小程序版/` 与 `同步服务/` 保留备选。
- 线上直连 curl 根路径 403（sharecode 门禁），要带 `?sharecode=…`；取 `sw.js` 等子资源先 `-c/-b` 存 cookie。
- 删界面卡片（v18.22）：必须同时删掉 `$('#btn-x').onclick = ...` 这类直接绑定，否则 `$` 返回 null 在启动时抛错；底层纯函数（如同步合并）保留供单测与将来备选。还要搜一遍其它文案里指向已删入口的提示（如「开启下方多设备同步」）。
- 单测里按 `<section class="view" id="view-X">` 切片时，导入页是 `<section class="view on" id="view-import">`，正则要允许 `on` 类：`/<section class="view[^>]*id="view-X"[^>]*>/`。
- 折叠/抽屉初态（v18.23）：DOM stub **不解析 HTML 里的 inline `style="display:none"`**，只认 JS 赋过的 `el.style.display`。所以每个折叠区都要有 `setXFold(bool)` 并在启动时显式调一次 `setXFold(false)`；否则 onclick 里读 `display === 'none'` 恒假，真浏览器正常而单测红。渲染函数只改 `innerHTML` 不会覆盖 display。
- e2e 空存档下「题库 / 错因」筛选栏本就没有可筛内容（`renderWF()` 留空、高度 0），断言别要求四行筛选条都 > 0，只查该出现的分类/题型栏 + 文案。
- 界面瘦身别硬删 `#import-bank-file` / `#btn-bankfile` / `#btn-import-bank`：`.workbuddy/tmp/` 下十几套既有 e2e 用 `setInputFiles('#import-bank-file', …)` 播题库，`mobimp-e2e` 还断言它在内置浏览器里不能 `display:none`。折叠 UI 可以，删选择器会连锁打挂回归。
- 折叠区联动（v18.24）：`btn-prompt` 原本收尾 `$('#paste-json').focus()`，把粘贴区折叠后必须在其前面调 `setManualImport(true)`，否则 focus 一个隐藏 textarea 等于没展开。
- **把控件折进 `display:none` 区前先扫 `.workbuddy/tmp/*e2e.js`**：`page.evaluate` 里直接设值的不受影响，但 `page.check/click('#id')` 要求可见（v18.25 只有 `exam-e2e` 3 处、`v1817-e2e` 1 处 `#p-exam` 要补幂等展开）。补法：`if (b && b.style.display === 'none') toggle.click()`，别无条件 click（会二次收起）。v18.32 统计页细项收进 `#s-more-box` 后，`weak-e2e`（2 处）、`srce2e`（1 处）、`reve2e`（1 处）都按此补了幂等展开；`reve2e` 另有 3 项 v18.23 错题本重排遗留老红（与统计页无关，已用 `git show HEAD:index.html` 对比确认）。
- **统计页首屏（v18.32）**：参考 Anki / 墨墨的记忆视角，只留「今日学习（今日已刷/正确率/连续打卡 + 一键复习到期）」「记忆状态四段条 `memoryBuckets`（未学/待加强/巩固中/已掌握；`q.rev` 仍在复习队列算巩固中，不算已掌握）」「未来 7 天到期 `dueByDay`（今天含逾期）」「最该补的 3 个考点 `topWeakTags`」「近 14 天趋势」；题型分布、题库掌握度、知识点三层、全量弱项、反复出错、出题质量、资料覆盖度全收进 `#s-more-box` 保留不删。单测里的 `secOf` 正则同样要允许 `class="view on"`。
- **今日主页（v18.33，默认首页）**：`#view-today` 取代 `#view-import` 成为默认 `view on`、导航首项 `data-view="today"`；`todayPlan/todayRingHTML/todayWeekHTML/todayDecksHTML/renderToday` 渲染 SVG 进度环、7 天打卡格、按 `Bank.cat` 聚合的科目卡片（点卡片 `startList(d.qs)` 直接开刷该科），`updateDue()` 里同步 `renderToday()`。默认首页变更影响老 e2e：`v1824-e2e`（桌面+手机两处）与 `v1831-e2e` 需先点 `#nav button[data-view="import"]` 再操作导入页；`v1830-e2e` 已改为动态读 `manifest.json` 的科目数/题数并恢复 HP 原勾选（HP 会在 ECS 管理台自行更新题库，别写死 3 科 784 题）。**ECS 重部署只覆盖网页与 `client.zip`，不动 `banks.json`/`config.json`，HP 的题库和设置不会丢。** `autoDiscoverShare()` 在启动时立即调用以即时显示下载卡，题库弹窗仍延后 2.8s；HP 已在 ECS 管理台把题库更新到 4 科 944 题并关闭 `autoLoad`（学员手动点载入），`v1830-e2e`/`v1831-e2e` 测试期间临时改配置后必须恢复原值。
- **错题按章节顺序连刷（v18.34）**：`wrongGroupsArr()` 按 `S.banks` 自然章节顺序（不再按题数降序）；`orderedWrongQs()` 按同顺序取全部错题并生成 `labels`（章节名），`startList(qs, msg, keepOrder, labels)` 第 3 参为 true 时不洗牌并把 labels 存进 `P`，`renderQ()` 顶部显示 `📖 章节名` chip；首屏「今日到期」`#btn-today-order` 与「全部错题」`#btn-wrong-order` 共用 `startOrderedWrong()`。老测试同步调整：`tests/unit.js` 2482/2483/2486 与 `v187-e2e.js` 的排序/文案断言。
- **举一反三优化（v18.35）**：`originSim(q, origin)` 按同题型/相近难度/共同考点算相似度并计入 `topicPick`；答错反馈 `objFeedbackHTML` 加 `kmPreviewHTML(q)` 当场预览「跟刚才最像的 3 道」（`simFirst:true` 让相似度压过分层权重，否则分层 +6 会把同题型高难度题挤掉）；`kmNextCard()` 每轮结算加 `#btn-km-origin`「🎯 回原题再验」，不必等三层通关；`TIER_HINT` 白话化但 `TIERS`/「顺藤摸瓜」按钮文案与 `data-km-start` 绑定**不可改**（老单测与 `v1815-e2e`/`v1826-e2e` 依赖）。e2e 播种注意 `addInitScript` 拿不到外部闭包 `mk`，要传序列化数据对象；答错测试要强制 `P.disp = ['A','B','C','D']` 恒等映射，否则随机乱序会把 `picked='B'` 判成答对。
- **自定义下拉 `mountBankPicker` 的「自动展开」与「手动折叠」必须分开（v18.28）**：渲染行绝不可写 `open = expanded[key] || arr.some(b => b.id === val) || val === 'cat:'+cat`——只要选中「整类刷」或当前分类下的库，该分类就恒展开，点分类箭头 `PICKER_STATE.expanded[key]` 怎么切都没用（用户表现为「初始能按、刷完题退出后按不动」）。改为 `pickerSyncExpand(selId, groups, val, lastVal, expanded)` 只在 `box._lastVal !== val` 时自动展开所在分类一次，渲染只认 `!!PICKER_STATE.expanded[key]`；`box` 重建（刷新/重开）时 `_lastVal` 丢失会再自动展开一次，之后仍可手动收起。
- 老 e2e 里的**硬编码版本号断言**会随版本推进变红：`v189-e2e` 原用 `/^18\.(9|1[0-9])$/` 正则（18.25 不匹配）、`v1817-e2e` 原写死 `APP_VER === '18.18'`。改成分段转数字比较或当前基线，**别用 parseFloat**（18.10 会读成 18.1 < 18.9）。
- `#p-bank` 被 `mountBankPicker()` 设成 `display:none`，真实可见的是 `#p-bank-pick`；e2e 断言首屏控件别拿 `#p-bank` 的 `getBoundingClientRect()`。
- **会话嵌套（v18.26）**：`startList()` 会 `P = newP(qs)` + `persistPractice()`，任何「从答题中途再开一轮练习」的功能（顺藤摸瓜、再练同考点、错过中再练）都会**把原会话 P 和断点一起冲掉**。挂起方案：进新会话前 `practiceSnapshot(P)` 存到 `KM.saved`，并让 `S.practice.suspended` 带着这张书签落盘；`clearPractice()` 清自己断点时别把 suspended 清掉；`resumePractice()` 优先 `suspendedSnap()`；恢复后 `S.practice = null; clearSuspended(); persistPractice()`，否则断点会一直优先跳回旧书签。
- 写「刷新后恢复」类 e2e 时，`addInitScript` 的播种必须写成 `if (!localStorage.getItem(key)) ...`：**reload 也会重跑 initScript**，无条件 setItem 会把刚落盘的存档覆盖掉，假红成「数据丢了」。
- e2e 里的版本号断言别写死当前版（每轮 +1 就红），写成「分段转数字 ≥ 该特性版本」，如 v1817 用 `p[0]>18 || (p[0]===18 && p[1]>=17)`。
- **选项乱序的一致性清单（v18.27）**：`P.disp` 是「展示位 → 原选项」的 map（`dispOptions` 按 `map[i]` 取 `opts['ABCDEF'.indexOf(map[i])]`），`dispAnswer` 的 `inv[map[i]]='ABCDEF'[i]` 是**原字母 → 展示字母**。凡是「按展示字母解释」的文案都要过 `explainDispText(text, map)`：答错反馈的解析 + 记忆卡（`objFeedbackHTML`）、结算页错题回顾展开的解析（`exReviewRowHTML`）。`explainHTML/explainKeys/explainHooks` 都吃换算后的文本，别只换 `explainHTML`。
- 解析字母换算必须**保守**：只认「选 X / 选项 X / X 项 / X 错 / X 对 / X、Y 是…」这类明确引用。题库实测 229 处命中，`AUTO_INCREMENT`、`NULL`、`80(C)5X`、`β(F)=F−(F⊖B)`、`f(t)` 都不能碰；`(C)` 单独括号**不做**（芯片型号会误伤）。map 为空（判断/填空/简答/关乱序）时原样返回。
- 构造乱序 e2e 题库时，options 必须按**原始顺序**写、让 `answer` 指向解析里标「对」的那句；若照着截图（已乱序）的顺序抄，答案和选项会错位，断言假红。
- **手机解析字号与空格键（v18.37）**：`@media (max-width:820px)` 只调字号不动排版（`.expl` 15px / `.feedback` 14.5px / `.ex-key`、`.ex-hook` 13.5px，padding、line-height、题干选项字号原样）；快捷键 `k === 'Enter' || k === ' ' || k === 'Spacebar'` 走 `#btn-next`，`shouldHandleShortcut` 已挡住输入框，未作答不跳题；`setKbdHint` 文案同步写「空格 / Enter」。e2e `v1837-ui-e2e.js` 用真手机视口读 `getComputedStyle`，别只断言 CSS 文本。
- **删整页 HTML 的连环清理（v18.38）**：撤掉 `#view-stats` 时，同页的顶层 `$('#s-more-toggle').onclick`、`$('#btn-stuck').onclick`、`$('#btn-src-bad').onclick`、`$('#today-stats').onclick` 与 `go('stats')` 必须一起清掉——单测 DOM stub 对任意 id 都返回元素，**测不出 null 报错**，真浏览器一启动就 TypeError。底层纯函数（`streakDays/memoryBuckets/dueByDay/topWeakTags/weakByTag` 等）保留不删，今日页与错题本小条仍用。老 e2e 中针对已删功能的断言属预期失效（如 `v1833-e2e` 的「看统计」），逐条改成新结构断言。e2e `v1838-e2e.js` 13/13；Playwright `addInitScript` **只接受一个 arg**，要传多个值必须打包成一个对象。
- **「已记熟」与 toast 操作按钮（v18.40）**：题目卡右上角 `#btn-familiar`（`margin-left:auto` 保证手机换行也靠右，模考/已作答隐藏）调 `markFamiliar()`：清 `wrong`/`rev`、打 `familiar: true`、自动下一题，不记 seen/对错；`toast(msg, type, action)` 第 3 参可挂「↩ 撤销」按钮，**`#toast-root` 是 `pointer-events:none`，`.toast-act` 必须显式 `pointer-events:auto`** 否则按钮点不到（e2e 抓到的真 bug）；`record()` 答错清 `familiar`；`familiar` 进 `normQ` 白名单与 `mergeBackupQ` 并集，`SHARE_Q_KEYS` 不含它（本机进度不进共享包）。e2e `v1840-e2e.js` 13/13，验证「刷新后保持」时撤销后需 `gotoQ(0)` 回到原题再点。
- **今日页可视化（v18.41）**：`#today-hero` 渐变主视觉（白字 + 白色进度环 + `#today-tag` 日期胶囊）；`#today-kpis` 4 张真实数据卡（`todayKpisHTML` 取 `S.log[today()]` 与 `todayPlan`）；`#today-week` 独立成卡，由 `todayWeekStats` / `todayWeekHTML` 画 7 天按量伸缩柱状图（`.wk-n` 柱顶数字、`.wk-track` 轨道、`height` 按最高日归一、最小 12%）、保留 `.week-cell.on/.today` 与「🔥 连续打卡」文案（旧单测与 `v1833-e2e` 依赖）；手机端 KPI 两列、`.week{gap:6px}` 防溢出。**e2e 播种 `t` 必须用本地 `getFullYear/getMonth/getDate`，不能用 `toISOString().slice(0,10)`**（跨零点会与 `today()` 差一天，柱子整体错位）。
- **错题本两组长列表折叠（v18.39）**：`#w-due-toggle` / `#w-rev-toggle` 与 `#w-due-list` / `#w-rev-list` 配套，`applyWrongSectionFold(key, open)` 只改 DOM、`toggleWrongSection(key)` 改 `S.wrongFold[key]` 并 `save()`，`renderWrong()` 按状态同步；顶层字段 `wrongFold` 必补 `load()` 白名单、`applyBackupObject` 重置与 `applyBackupMerge` 保留。e2e `v1839-e2e.js` 14/14，验证刷新保持时必须给 `addInitScript` 播种加 `if (!localStorage.getItem(key))` 保护，否则 reload 重播会把刚存的折叠状态冲掉。
- **云服务分享链接复导（v18.42）**：根因不是服务端，而是客户端 `SHARE_SEEN_KEY` 单条签名命中后静默跳过 + 手动 `pullSharePack()` 只认 `public-banks.json` 不认 `/?s=编号`。现按 sid 分别记 seen（`shareSeenMap/Get/Set/Clear`，兼容旧单条字符串）、`autoDiscoverShare(force)` 支持一键重导、`#btn-cloud-reload` 与 `#cloud-hint` 常显状态、`shareApiUrlFromInput()` 兼容 `/?s=`/`manifest.json`/`public-banks.json`/裸域名，404 明确提示「分享链接已失效或已被删除」。e2e `v1842-cloud-e2e.js` 用 `ctx.route` 把 ECS 首页 HTML 顶替成本地 `index.html`、其余 manifest/public-banks 走真 ECS，15/15。
- **云服务资料删除与快照（v18.43 / v18.44）**：`shuati_server.py` 的 `/api/delete`（`scope=cat/bank/question`）、`/api/inventory`、`/api/questions`、`/api/trash`、`/api/trash/restore` 全部需 `_auth()`；`backup_banks(tag)` 在删除与上传覆盖前都留完整快照到 `trash/`（文件名带毫秒，避免同秒碰撞；配 `.cfg.json` 保存 selected/shares，恢复时保留当前口令），最多 10 份，`do_GET` 对 `/trash*` 一律 403。**坑：`bank_of()` 若自己再调 `load_full_banks()`，返回的对象与 `/api/delete` 手里的 `d` 不是同一份，删了不落盘** —— 必须传 `d` 进去。删科目后要用旧科目名把 `config.selected` 索引重排、从各 `shares[].cats` 去掉已删科目，再 `rebuild_public(cfg)`。`admin.html` 有「🗑️ 资料管理」逐级删除树、「🛟 误删找回」、分享「🔍 测链接」、合并上传覆盖同名科目确认；上传成功后要同时 `refreshTrash()`。测试：`v1843-api-test.py` 19/19、`v1843-admin-e2e.js` 14/14（本地隔离服务 `v1843-srv.py`）。
- **选项乱序与逐项解析对齐（v18.17 / v18.27 / v18.43）**：`P.disp` 只打乱展示顺序，`record()` 仍落 canonical 题；`dispAnswer/dispView/gradeChoiceView` 负责判分与「正确答案」，`explainDispText()` 负责解析正文。v18.27 只换算句内引用（「选 B / B 项 /（A 错）」），**漏掉了题库里「【选项分析】」的逐项行 `A．正确。…`（全角句点 `．` U+FF0E，196 条全是这个写法）**，导致「正确答案：B」却先写「A．正确」。v18.43 在 `explainDispText` 前加 `remapOptionAnalysis(text, conv)`：匹配 `/^(\s*)([A-F])(\s*)([．.、:：\)）])(\s*)((?=不正确|不符合|正确|错误|对|错).*)$/`（**必须有判定词**，否则会把正文里的「A、D 是等幅周期振荡」误当逐项行、把行内引用二次换算成 `C、C`），换算开头字母 + 连续 ≥2 条按展示 A→B→C→D 排序并保留原空格标点。e2e `v1843-e2e.js` 用 HP 截图原题 + 固定 `P.disp[0]='DABC'` 复现，16/16；e2e 里练习提交按钮是 `#btn-next`（不是 `#btn-submit`），`#p-type` 全部题型的值是 `''`（不是 `'all'`），关掉乱序要显式设 `P.disp[0]='ABCD'` 而不是 `null`。
- **手机端刷题页外壳（v18.44）**：HP 反馈「手机端格式整体错乱」。现 `#p-run .p-top` 手机端 `flex-wrap:nowrap` 压成一行（隐藏重复 `#p-idx`，`#btn-star`/`#btn-prev` 用 `.lb-full`/`.lb-mini` 双标签缩成 ☆/← 图标；注意 `renderQ()` 里刷新收藏状态时改 `sb.innerHTML` 而不是 `textContent`，否则双标签会被冲掉）；题卡元信息用 `.q-meta > .q-meta-l + #btn-familiar`，长考点只会在左列内部换行，「✅ 已记熟」始终钉右上角。`syncRunChrome()` 用 MutationObserver 监听 `#p-run` style + `go()` 调用，刷题时给 body 挂 `.p-running` 收起 `.side-foot`「今日待复习」横幅并重测 `--tabbar-h`（106→59px）；`.p-actions` 手机端改 `position:fixed;bottom:var(--tabbar-h)`，配 `body.p-running .main{padding-bottom:calc(var(--tabbar-h,59px) + 96px)}`。**DOM stub 的 `document.body` 没有 `classList`，`syncRunChrome` 必须先判 `document.body && document.body.classList`**；单测里访问沙箱 DOM 要用 `R('document.querySelector(...)')`，且 `P` 是沙箱 let，须在沙箱内 `R('P = newP(...)')` 赋值。e2e `v1844-mobile-e2e.js` 18/18。
- **行内分号逐项解析与多选题答案顺序（v18.45）**：题库还有一种写法是一行分号串 `A 错：…；B 对：SHOW GRANTS FOR 'reader'@'localhost'; 只查看不改动；C 对：…；D 错：…`，v18.43 的逐行 `remapOptionAnalysis` 覆盖不到；SQL 自带 `';` 会让 `explainHTML()` 的 `split(/[；;]\s*/)` 把「只查看不改动」拆成孤儿要点。新增 `orderOptionAnalysis(text)` 放在 `explainDispText` **出口**：按 `([；;\n]+)` 切分识别判定头（`[A-F]` + 分隔符或「对/错/正确/不正确」），把无判定头的后续片段当附注并入所属选项（句尾句号改逗号），按展示字母 A→B→C→D 排序后按原主分隔符（分号或换行）拼回；**只有 ≥2 个不同选项头才动，孤立组保留原标点**，避免破坏普通正文与 v18.43 换行式解析。另 `dispAnswer(q, map)` 对数组 `q.answer.map(conv).sort()`，消除多选题映射后「正确答案：D、A」的乱序（旧单测 2 条期望 `['B','A']` 已同步改为 `['A','B']`）。e2e `v1845-inline-order-e2e.js` 25/25（BADC、CDAB 两种映射 + 未乱序 + 模考错题回顾 + 手机端 + 截图核验）；注意「正确答案：A、D」中间有顿号，e2e 正则别写成 `A\s*D`。
