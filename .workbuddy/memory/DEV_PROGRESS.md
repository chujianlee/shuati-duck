# 刷题鸭 · 开发进度追踪

> 用途：追踪每一个「单问题闭环」的完成状态，方便后续完整项目开发（含手机端、部署、分享包）。
> 规则：**每次任务完成必须追加一条，只增不覆**；一行 = 一个独立问题。
> 闭环口径见 `.workbuddy/skills/shuati-dev-loop/SKILL.md`：一次只解决一个问题 → 加有效测试 → 测试通过 → 写本条 → Git 提交 → 完善 skill。

## 当前基线（2026-12-30）

| 项 | 值 |
|---|---|
| 本地版本 | v18.42（`index.html` + `桌面版/刷题鸭.html`） |
| Git | 本地 `main`，公开远端 `https://github.com/chujianlee/shuati-duck`（历史与工作树均无 Key 与私人题库，每轮自动推送）；最近提交 `87c84c3` |
| 单测 | `node tests/unit.js` → 1736 项全绿 |
| 闭环验收 | `node tests/dev-loop.js` → 21/21；`v1842-cloud-e2e.js` 15/15（本地 HTML 顶替 + **真 ECS LIVE=1 双端 15/15**）；`v1843-api-test.py` 19/19、`v1843-admin-e2e.js` 14/14、`share-pkg-e2e` 13/13；回归 `v1841-e2e` 12/12 / `v1840-e2e` 13/13 / `v1839-e2e` 14/14 / `v1838-e2e` 13/13 / `v1833-e2e` 10/10 / `mobile-flow-e2e` 15/15 / `desktop-e2e` 15/15 |
| 线上 | v18.42，SW `shuati-duck-v22`（2026-12-30 统一上线，链接 `?sharecode=IHSDFXOMZA` 不变）；四线 + ECS 一致 |
| 分享包 | v18.42（`分享包/刷题鸭_分享版_v18.42/` + `.zip`，9 文件 / UTF-8 名标志 / 顶层文件夹，`share-pkg-e2e` 13/13） |
| 未部署 | 无（线上 workbuddy.host / 分享包 / ECS 均 v18.42；ECS `banks.json` 题库数据、`config.json`、`shares` 与 `/client.zip` v18.42 已就位，服务端 10 份快照与资料删除已生效） |

## 进度流水（append-only）

| 日期 | 阶段 | 解决的问题（单问题） | 主要改动 | 测试 | 提交 |
|---|---|---|---|---|---|
| 12-14 | 核心修复 | PDF 一键导入失败 | pdf.js 4.0.379 → 3.11.174，worker 同源 | 单测 + `pdf-import-e2e` | `852bf2b` |
| 12-23 | 功能 | 知识点渐进掌握「顺藤摸瓜」 | L1/L2/L3 分层推题 + 错因联动 + 掌握卡 + 双路线 AI 补题 | 单测 1311 + `v1815-e2e` 17/17 | `5705050` |
| 12-23 | 体验 | 题库管理冗杂、首屏看不到题 | 三卡合两卡、低频收进「⋯ 更多」抽屉、掌握卡默认 3 个 | 单测 1320 + `v1816-e2e` 13/13 | `a057207` |
| 12-23 | 体验 | 记住「这题选 B」的选项肌肉记忆 | 会话层 `P.disp` 展示映射打乱选项，canonical 不动 | 单测 1363 + `v1817-e2e` 21/21 | `fb37c74` |
| 12-24 | 体验 | 解析平铺一大段、没重点不便记忆 | 要点拆分 + `**加粗**` + 本地「记这几个词 / 联想一下」记忆卡 | 单测 1379 + `v1818-e2e` 8/8 | `c0b443f` |
| 12-24 | 工程化 | 建立单问题闭环流程、进度记忆与 skill | `DEV_PROGRESS.md` + `shuati-dev-loop` skill + `tests/dev-loop.js` + `.gitignore` 例外 | `dev-loop.js` 19 项 / `unit.js` 1379 项 | `d78dbf2` |
| 12-24 | 手机端·修 bug | 恢复备份后选项乱序静默失效 | `applyBackupObject` 重置 S 补 `shuffleOpts: true`；`dev-loop.js` 门禁失败优雅报告 | `unit.js` 1384 项 / `mobile-flow-e2e` 12/12 | `bd79514` |
| 12-24 | 手机端·数据安全 | 备份当题库粘贴/拖入会静默清空本机进度 | `confirmBackupOverwrite` 覆盖前摆出「本机现状 vs 备份内容」并二次确认；`modal()` 补 `onCancel` | `unit.js` 1404 项 / `mobile-flow-e2e` 15/15 | `13ac786` |
| 12-25 | 部署 | 线上与分享包落后本地六轮 | HP 同意后统一上线 v18.15～v18.20（SW `v6`）、重出 `分享包/刷题鸭_分享版_v18.20` + zip | 线上 curl 核验 v18.20 / SW v6；密钥扫描干净 | `4eb0995` |
| 12-25 | 手机端·功能 | 手机导入电脑备份会冲掉本机已刷的错题进度 | 恢复确认框加第三出口「🔀 合并留进度」：内容听备份、进度/错题/收藏/错因/掌握度/模考成绩取并集，`modal()` 补 `extraBtn` | `unit.js` 1432 项 / `v1821-e2e` 15/15 / `mobile-flow-e2e` 15/15 | `53d8895` |
| 12-25 | 部署 | v18.21 需同步到手机 | HP 同意后上线 v18.21（SW `v7`），重出 `分享包/刷题鸭_分享版_v18.21` + zip | 线上 curl 核验 v18.21 / SW v7；密钥扫描干净 | `0b95ca4` |
| 12-25 | 界面瘦身 | 设置页按钮墙、未部署同步卡与重复小字 | 删「多设备同步」卡与手机入口里的同步引导；数据管理主行只留导出/导入/更多，低频收抽屉；每页去重复说明 | `unit.js` 1444 项 / `v1822-e2e` 9/9 | `0acd01e` |
| 12-25 | 界面瘦身② | 错题本一页 6 张卡、首屏找不到「开始重练」 | 首屏只留「⚡ 一键复习今天 + 筛选范围一行 + 今日到期」；四行筛选条折成「筛选 ▾」、掌握卡默认收起并移到末尾、打印按钮并入全部错题卡；已有 `_wf` 筛选条件时自动展开；`setWrongFilterFold/setWrongKmFold` 显式初始化 | `unit.js` 1456 项 / `v1823-e2e` 16/16 | `e287c02` |
| 12-25 | 界面瘦身③ | 导入页 ③ 粘贴 JSON 大卡占一整屏、手动导入要点两下 | ① 明确为资料/题库/备份自动识别的智能入口；③「没 Key？手动导入」折成一行 `#manual-box` 默认收起；点「生成提示词」自动展开并聚焦粘贴框；不删任何文件选择器与绑定（十几套既有 e2e 与手机内置浏览器兼容依赖） | `unit.js` 1468 项 / `v1824-e2e` 13/13 | `8cbf86b` |
| 12-25 | 界面瘦身④ | 练习设置四个表单挤一屏、题库排序要进抽屉点两次 | 练习设置默认只留「范围 / 顺序 / 开始」，题型/题量/打乱选项/模考模式+时长收进 `#p-more-box`「更多设置 ▾」；题库行内补 ↑↓ 排序（桌面 hover 浮现、当前行与触屏常显），删抽屉里重复的 `bank-up/bank-down` 及绑定；同步修 3 套老 e2e 的过期断言与折叠后 `page.check` 可见性 | `unit.js` 1481 项 / `v1825-e2e` 18/18 + 8 套老 e2e 回归全绿 | `2ab9db5` |
| 12-25 | 部署 | 界面瘦身四刀后线上与分享包落后本地四轮 | HP 同意后统一上线 v18.25（SW `v7`→`v8`）、重出 `分享包/刷题鸭_分享版_v18.25` + zip | 线上 curl 核验 v18.25 / SW v8；密钥扫描干净；四线一致 | `6f76d0b` |
| 12-25 | 修 bug | 答错点「顺藤摸瓜」练完 3 道后「继续答题」从头重答，原练习的答题记忆丢失 | `startList` 整体替换 `P`/`S.practice` 前用 `practiceSnapshot()` 挂起原会话（`KM.saved` + `S.practice.suspended`）；`persistPractice/clearPractice/hasResume/renderResumeCard/resumePractice` 支持挂起书签；结算页「结束」变「↩️ 回到刚才的练习」直接回断点；非顺藤摸瓜入口 `clearSuspended()` | `unit.js` 1509 项 / `v1826-e2e` 15/15 + 6 套回归全绿 | `774bc0c` |
| 12-25 | 修 bug | 选项乱序成功后，解析里的选项字母（如「（B 对）」）不跟着变，与「正确答案：A」自相矛盾 | 新增 `explainDispText(text, map)`：按展示映射换算「选 B / B 项 /（A 错）/ B 对、A 错 / A、D 是…」等明确引用，英文词、芯片型号、公式不碰；`objFeedbackHTML` 的解析与记忆卡、`exReviewRowHTML` 展开解析统一改用换算后文本 | `unit.js` 1533 项 / `v1827-e2e` 10/10 + 6 套回归全绿 | `69ab073` |
| 12-25 | 部署 | v18.26 + v18.27 本地/桌面版验证完，线上与分享包落后两轮 | HP 同意后统一上线 v18.27（`.publish/index.html` 同步、SW `v8`→`v9`）、重出 `分享包/刷题鸭_分享版_v18.27` + zip（9 文件 / UTF-8 名标志 / 顶层文件夹）；`share-pkg-e2e` 改为自动挑最新 zip 并按包内版本断言 | 线上 curl 核验 v18.27 / SW v9 / `explainDispText` 在位；密钥扫描干净；`share-pkg-e2e` 13/13；`dev-loop.js` 19/19；四线一致 | `f32e303` |
| 12-26 | 修 bug | 「题库范围」下拉的分类折叠箭头有时点不动：初始能点，选了「整类刷」或刷完题退出回来就按不动 | 根因 `mountBankPicker` 渲染时把「当前选中分类」（`expanded[key]` 或 `arr.some(...)` 或 `val==='cat:'+cat`）恒展开，盖掉手动折叠；拆出 `pickerSyncExpand(selId, groups, val, lastVal, expanded)`，只在选中值变化时自动展开所在分类一次，渲染只认 `PICKER_STATE.expanded[key]`，之后随时可手动收起/展开 | `unit.js` 1553 项 / `v1828-e2e` 20/20 + 6 套回归全绿 | `abc0f15` |
| 12-26 | 部署 | v18.28 本地/桌面版验证完，线上与分享包落后一轮 | HP 同意后统一上线 v18.28（`.publish/index.html` 同步、SW `v9`→`v10`）、重出 `分享包/刷题鸭_分享版_v18.28` + zip（9 文件 / UTF-8 名标志 / 顶层文件夹）；`zip-share.py` 改为命令行传版本号 | 线上 curl 核验 v18.28 / SW v10 / `pickerSyncExpand` 在位；密钥扫描干净；`share-pkg-e2e` 13/13；`dev-loop.js` 19/19；四线一致 | `2a6a9f3` |
| 12-26 | 功能 | HP 已整理好各科题库想共享给别人选科目刷，又嫌重出分享包麻烦；已买阿里云 ECS | 设置→数据管理→更多新增「📤 导出共享题库包」：`buildSharePack` 按 `Bank.cat` 归组输出顶层 `cats`（刻意不用 `banks`，避免被 `parseBankFile` 误判备份弹覆盖确认），`cleanShareQ` 只留题目本体字段，自动剔除 `ai.key`、做题记录、错题、收藏与统计；导入页 ① 卡底新增折叠「📥 从共享链接载入题库」：`pullSharePack` 拉 ECS 上的 `banks.json`，按科目勾选后经 `sharePackToItems` 复用 `importBankFiles` 按题干去重入库，不覆盖本机进度；地址记在独立槽 `shuati_duck_v1_shareurl` 不进 S | `unit.js` 1575 项 / `v1829-e2e` 15/15（本地 HTTP 模拟 ECS 全链路）/ 6 套回归全绿 | `ed27dea` |
| 12-26 | 部署 | v18.29 本地/桌面版验证完，线上与分享包落后一轮 | HP 同意后统一上线 v18.29（`.publish/index.html` 同步、SW `v10`→`v11`）、重出 `分享包/刷题鸭_分享版_v18.29` + zip（9 文件 / UTF-8 名标志 / 顶层文件夹）；已给 HP ECS Nginx 静态托管步骤（开 CORS，更新题库只换 `banks.json`） | 线上 curl 核验 v18.29 / SW v11 / `buildSharePack` 在位；密钥扫描干净；`share-pkg-e2e` 13/13；`dev-loop.js` 19/19；四线一致 | `23efb98` |
| 12-26 | 功能 | HP 想「云端上传后链接自动载入、自己能管理开放哪些科目」，嫌每次手动传文件麻烦 | ECS 服务端升级为带口令的管理台 `admin.html` + `/api/login`/`upload`/`config`/`status`（token 鉴权、禁读 `config.json`）：拖入共享题库包即更新 `banks.json`，勾选开放科目后自动生成只含开放科目的 `public-banks.json` 与 `manifest.json`；刷题鸭 `autoDiscoverShare()` 在 http(s) 下自动发现同源清单，默认弹窗一键确认（也可切全自动），`SHARE_SEEN_KEY` 签名避免重复弹，复用 `sharePackToItems` + `importBankFiles` 按题干去重不动进度 | `unit.js` 1585 项 / `v1830-e2e` 12/12（真 ECS 自动发现 + 勾选科目生效）/ 管理台上传 API 与鉴权验证 / 3 套回归全绿 | `03cbb22` |
| 12-26 | 部署 | v18.30 本地/桌面版/ECS 验证完，线上与分享包落后一轮 | HP 同意后统一上线 v18.30（`.publish/index.html` 同步、SW `v11`→`v12`）、重出 `分享包/刷题鸭_分享版_v18.30` + zip（9 文件 / UTF-8 名标志 / 顶层文件夹） | 线上 curl 核验 v18.30 / SW v12 / `autoDiscoverShare` 在位；密钥扫描干净；`share-pkg-e2e` 13/13；`dev-loop.js` 19/19；四线一致 | `9691165` |
| 12-27 | 功能 | 想让别人从网站直接下载本地客户端，不用再单独发分享包 | 首页导入页新增「💻 下载本地客户端（Windows）」渐变卡 `#client-card`（默认隐藏，由 `manifest.client` 控制显隐与版本，不受 autoLoad/seen 影响）；ECS `shuati_server.py` 在 manifest 中输出 `client`（url `/client.zip`、带版本的文件名、大小），`/manifest.json` 请求时实时重建，上传新 `client.zip` 无需重启；`aliyun_deploy.py` 自动把版本最高的分享包 zip 上传为 `/client.zip` | `unit.js` 1594 项 / `v1831-e2e` 8/8（真 ECS 下载 zip 并校验 9 文件 / UTF-8 名标志 / 顶层文件夹 / 包内版本 18.31 / 桌面安装脚本）/ 3 套回归全绿 | `3620b3a` |
| 12-27 | 部署 | v18.31 本地/桌面版/分享包/ECS 验证完，线上托管落后一轮 | HP 同意后上线 v18.31（`.publish/sw.js` 的 `CACHE` `v12`→`v13`），分享包 v18.31 已重出 | 线上 curl 核验 v18.31 / SW v13 / `applyClientCard` 在位；密钥扫描干净；`share-pkg-e2e` 13/13；`dev-loop.js` 19/19；四线一致 | `ecc78e1` |
| 12-27 | 界面精简 | 统计页 8 张大卡全展开、看起来乱且错题指标没行动意义；参考 Anki / 墨墨的记忆视角 | 首屏重排为 4 块：「今日学习（今日已刷/正确率/连续打卡 + 一键复习到期）+ 记忆状态四段条（未学/待加强/巩固中/已掌握）」「未来 7 天到期复习（今天高亮）」「最该补的 3 个考点（可点开练）」「近 14 天趋势」；新增纯函数 `streakDays/memoryBuckets/dueByDay/topWeakTags`；原题型分布、题库掌握度、知识点三层、全量弱项、反复出错、出题质量、资料覆盖度全部保留并收进 `#s-more-box`「📂 更多统计」默认收起 | `unit.js` 1613 项 / `v1832-e2e` 10/10（真 784 题首屏 + 折叠）/ 9 套回归全绿 | `469571a` |
| 12-27 | 部署 | v18.32 本地/桌面版验证完，三处仍 v18.31 | HP 同意后「三处全同步」：上线 workbuddy.host（SW `v13`→`v14`）、重出分享包 v18.32 + zip、`aliyun_deploy.py` 同步 ECS 网页与 `/client.zip` v18.32（manifest 版本自动跟到 18.32） | 线上 curl 核验 v18.32 / SW v14 / `memoryBuckets` 在位；密钥扫描干净；`share-pkg-e2e` 13/13；`v1831-e2e` 8/8；`v1830-e2e` 12/12；四线 + ECS 一致 | `2ca4221` |
| 12-28 | 界面精简 | 整体流程入口反了（默认首页是导入页）、术语黑话多、缺可视化总览；参考 Anki / 墨墨 / 百词斩 | 新增 `#view-today`「🏠 今日」为默认首页：SVG 今日进度环（已刷 / 到期）、「⚡ 开始今日学习 / 📚 学点新题」一键开刷、7 天渐变打卡格 + 连续打卡、按科目卡片（到期角标 + 掌握度小条，点卡片 `startList` 直接开刷该科）、底部轻量入口；`updateDue()` 同步 `renderToday()`；文案通俗化（错题本页头去间隔数字、出题质量→题目有误反馈、资料覆盖度→资料刷完没） | `unit.js` 1630 项 / `v1833-e2e` 10/10（真 784 题首屏 + 科目卡点开刷）/ 11 套回归全绿 | `37e7a72` |
| 12-28 | 部署 | v18.33 本地/桌面版验证完，三处仍 v18.32 | HP 同意后「三处全同步」：上线 workbuddy.host（SW `v14`→`v15`→`v16`，末次修正为 `autoDiscoverShare` 立即显示下载卡、弹窗仍延后 2.8s）、重出分享包 v18.33 + zip、`aliyun_deploy.py` 同步 ECS 网页与 `/client.zip` v18.33（不动 `banks.json`/`config.json`） | 线上 curl 核验 v18.33 / SW v16 / `renderToday` 在位；密钥扫描干净；`share-pkg-e2e` 13/13；`v1831-e2e` 8/8；`v1830-e2e` 12/12；`v1833-e2e` 10/10；四线 + ECS 一致 | `5cd86f9` |
| 12-28 | 错题本·功能 | 整体刷教育学错题只能一章一章点「只刷这组」，且分组按题数乱排，没有按章节顺序连刷 | `wrongGroupsArr` 改按题库自然（章节）顺序；新增 `orderedWrongQs()` 按章节顺序取全部错题并产出章节标签；`startList(qs, msg, keepOrder, labels)` 支持不洗牌 + 章节标签；首屏「今日到期」与「全部错题」卡头各加「📖 按顺序连刷」按钮，`renderQ()` 顶部显示当前章节 chip | `unit.js` 1643 项 / `v1834-e2e` 6/6（真教育学错题按章连刷 + 章节标签随题切换）/ 4 套回归全绿 | `68aaed9` |
| 12-28 | 举一反三·体验 | 用户觉得「顺藤摸瓜」差点意思：点之前不知道练什么、推的题跟原题关联弱、练完不能立刻回原题验证 | 新增 `originSim(q, origin)`（同题型/相近难度/共同考点）计入 `topicPick` 排序；答错反馈新增 `kmPreviewHTML(q)`（按 `simFirst` 相似度优先预览「跟刚才最像的 3 道」并标同题型/同考点）；`kmNextCard()` 每轮结算新增「🎯 回原题再验」`#btn-km-origin`；`TIER_HINT` 改大白话；保留「顺藤摸瓜」按钮与挂起/恢复闭环 | `unit.js` 1656 项 / `v1835-e2e` 9/9（预览、相似题、回原题再验）/ 5 套回归全绿 | `3d2c1d5` |
| 12-28 | 部署 | v18.34 + v18.35 本地/桌面版验证完，三处仍 v18.33 | HP 同意后「三处全同步」：上线 workbuddy.host（SW `v16`→`v17`）、重出分享包 v18.35 + zip、`aliyun_deploy.py` 同步 ECS 网页与 `/client.zip` v18.35（不动 `banks.json`/`config.json`） | 线上 curl 核验 v18.35 / SW v17 / `kmPreviewHTML` 在位；密钥扫描干净；`share-pkg-e2e` 13/13；`v1831-e2e` 8/8；`v1830-e2e` 12/12；`v1834-e2e` 6/6；`v1835-e2e` 9/9；四线 + ECS 一致 | `83f1dee` |
| 12-29 | 云服务·功能 | 云端只有一份全局分享（理工科只能发一个链接），且管理台上传只认共享题库包格式，备份/单题库 JSON 发不进去 | 服务端 `shuati_server.py` v2：`shares[]` 多分享（`/api/shares/save` 与 `/api/shares/delete`、`/?s=<编号>` 走 `manifest.json?s=`/`public-banks.json?s=`，按科目名筛选，绝不外传未选科目），`pick_cats` 同时兼容默认分享的索引型 `selected` 与分享的科目名；`to_sharepack` 把共享包/备份(`banks`)/单题库(`questions`)/纯题数组统一归一化并只留题目本体字段（`cleanQ` 剥掉 `sk-`、`ai`、进度）。管理台重写：分享链接列表（复制/编辑/删除/新建）、拖入多文件多格式合并、默认分享按科目勾选。客户端 `shareIdFromUrl()` 读 `?s=` 带进 manifest/public-banks 请求，弹窗显示「来自分享：<名称>」，seen 签名含分享编号。修管理台编辑框 CSS `display:none` 盖掉 `style.display=''` 导致新建分享打不开的真 bug | `unit.js` 1665 项 / 接口 29/29（本地服务副本）/ `v1836-e2e` 14/14 / 回归 7 套全绿 | `0f575a6` |
| 12-29 | 部署 | 多分享服务端与修复版管理台需同步到 HP 的 ECS | `aliyun_deploy.py` 推 `server.py`/`admin.html`/网页 v18.36/`client.zip` v18.36；修 `pick_cats` 兼容索引后默认清单恢复 4 科 944 题；真实 ECS 上建→验→删临时分享（1 科 259 题）并确认 `autoLoad=false`、`selected=[0,1,2,3]`、4 科 944 题原样 | 线上 API 验收 + 浏览器验证管理台编辑器可开；`v1831-e2e` 8/8 / `v1830-e2e` 12/12 / `v1834-e2e` 6/6 / `v1835-e2e` 9/9 / `share-pkg-e2e` 13/13；`v1836-e2e` 14/14 | `0f575a6` |
| 12-29 | 部署 | v18.36 本地/桌面版/分享包/ECS 验证完，线上 workbuddy.host 仍 v18.35 | HP 同意后上线 v18.36（`.publish/index.html` 同步、SW `v17`→`v18`）；分享包 v18.36 已重出 | 线上 curl 核验 v18.36 / SW v18 / `shareIdFromUrl` 在位；密钥扫描干净；四线 + ECS 一致 | `0a9051f` |
| 12-29 | 云服务·修 bug | 管理台直接传自己题库的 JSON（如 4 份医学 `{name,cats:[{cat,questions}]}`）报「识别不了这个 JSON」，必须回刷题鸭导出共享包；且上传会整包替换，传医学会冲掉原理工科 4 科 944 题 | 管理台 + 服务端 `to_sharepack` 增认**原生分类题库** `{name,cats:[{cat,questions}]}` / 无 name 的 `{cats}` / `{data}`：顶层 name 当科目（缺省用文件名）、每章当题库；新增上传模式：默认「合并进现有题库」（同名科目覆盖、其他保留、默认分享勾选按名保留、否则全开放），另留「清空后替换全部」；覆盖前把旧 `banks.json` 存为 `banks.prev.json`（禁止直接下载）；上传返回 `added/updated/ncat/totalAll`，管理台提示「新增 X 科 / 更新 Y 科，现有 N 科 M 题」 | 接口 42/42（本地副本）/ `v1837-e2e` 12/12（真 4 份医学 JSON 合并→8 科 2983 题、默认链接仍 944、分享 1 科 978 题、替换模式）/ `v1836-e2e` 14/14；客户端未改（APP_VER 仍 18.36） | `993411a` |
| 12-29 | 手机体验 + 快捷键 | 手机端答案解析字体太小；电脑端「下一题」按钮位置别扭，想要空格键下一题 | `@media (max-width:820px)` 只放大字号不改排版：`.expl` 13→15px、`.feedback` 13→14.5px、`.ex-key/.ex-hook` 13.5px、结构化解析小字同步调大，padding/line-height 与题干选项字号不变；练习页快捷键新增 `Space`/`Spacebar` 与 Enter 同效（未作答不跳题，输入框内不抢键），`setKbdHint` 提示改「空格 / Enter」 | `unit.js` 1672 项 / `v1837-ui-e2e` 14/14（真手机视口计算样式 + 无横向溢出 + 空格键闭环）/ `share-pkg-e2e` 13/13 / 回归 `v1811-e2e` 24/24 / `mobile-flow-e2e` 15/15 / `v1817-e2e` 21/21 / `v1833-e2e` 10/10；桌面版与分享包已同步 v18.37 | `198a4dd` |

| 12-29 | 部署 | v18.37 本地/桌面版/分享包验证完，线上与 ECS 仍 v18.36 | HP 同意「三处全同步」：上线 workbuddy.host（SW `v18`→`v19`）、`aliyun_deploy.py` 同步 ECS 网页与 `/client.zip` v18.37（不动 `banks.json`/`config.json`）；分享包 v18.37 已是最新 | 线上 curl 核验 v18.37 / SW v19 / 空格键分支在位；ECS curl 核验 v18.37 / client.zip v18.37 / 4 科 944 题 / `autoLoad=false` 原样；`share-pkg-e2e` 13/13、`dev-loop.js` 19/19；四线 + ECS 一致 | `ba20b71` |

| 12-29 | 界面减法⑤ | HP 觉得「学习统计」没存在必要，要阉割掉，最多在错题本留个可有可无的小东西 | 撤掉导航 `data-view="stats"` 页签、`#view-stats` 整段 HTML、今日页 `#today-stats` 入口与 `go('stats')`；清掉只服务统计页的顶层绑定（`#s-more-toggle`/`#btn-stuck`/`#btn-src-bad`），避免删 DOM 后 null 报错；`renderStats()` 改为只更新错题本 `page-head` 下的一行淡色小字 `#w-mini-stat`（「连续打卡 X 天 · 今日已刷 Y 题（正确率 Z%）」，12px、`--text-3`），由 `renderWrong()` 带动刷新；底层纯函数（streakDays/memoryBuckets/dueByDay/topWeakTags 等）保留供今日页与单测 | `unit.js` 1680 项 / `v1838-e2e` 13/13（桌面+手机无报错、小条随答题刷新）/ `v1833-e2e` 10/10（更新统计入口断言）/ 回归 `v1837-ui-e2e` 14/14 / `v1811-e2e` 24/24 / `mobile-flow-e2e` 15/15 / `v1817-e2e` 21/21 / `v1823-e2e` 16/16 / `v1825-e2e` 18/18 / `share-pkg-e2e` 13/13；桌面版已同步，线上/分享包待同步 | `211d940` |

| 12-29 | 部署 | v18.38 本地/桌面版验证完，线上、分享包与 ECS 仍 v18.37 | HP 同意「三处全同步」：上线 workbuddy.host（SW `v19`→`v20`）、重出分享包 v18.38 + zip、`aliyun_deploy.py` 同步 ECS 网页与 `/client.zip` v18.38（不动 `banks.json`/`config.json`） | 线上 curl 核验 v18.38 / 无 `view-stats` / 有 `w-mini-stat` / SW v20；ECS curl 核验 v18.38 / client.zip v18.38 / 4 科 944 题 / `autoLoad=false` 原样；`share-pkg-e2e` 13/13、`dev-loop.js` 19/19；五线一致 | `38635e9` |

| 12-29 | 错题本体验 | 用户截图反馈「今日到期」「今日复习」两组长列表展开后要一直往下滑，浪费时间，需要一键收起 | 两卡标题旁各加「收起 ▴ / 展开 ▾」按钮 `#w-due-toggle` / `#w-rev-toggle`，复用 `applyWrongSectionFold/toggleWrongSection` 幂等切换；折叠状态进 `S.wrongFold` 顶层字段（补 `load()` 白名单、`applyBackupObject` 重置与 `applyBackupMerge` 保留本机偏好），`renderWrong()` 每次按状态同步，刷新不丢；默认展开 | `unit.js` 1694 项 / `v1839-e2e` 14/14（收起后列表高度 688→0、刷新保持、手机无溢出）/ 回归 `v1823-e2e` 16/16 / `v1825-e2e` 18/18 / `v1838-e2e` 13/13 / `v1833-e2e` 10/10 / `v1837-ui-e2e` 14/14 / `mobile-flow-e2e` 15/15 / `share-pkg-e2e` 13/13；桌面版已同步，线上/分享包待同步 | `8de6088` |

| 12-29 | 部署 | v18.39 本地/桌面版验证完，线上、分享包与 ECS 仍 v18.38 | HP 同意「三处全同步」：上线 workbuddy.host（SW `v20`→`v21`）、重出分享包 v18.39 + zip、`aliyun_deploy.py` 同步 ECS 网页与 `/client.zip` v18.39（不动 `banks.json`/`config.json`） | 线上 curl 核验 v18.39 / `w-due-toggle` 在位 / SW v21；ECS curl 核验 v18.39 / client.zip v18.39 / 4 科 944 题 / `autoLoad=false` 原样；`share-pkg-e2e` 13/13、`dev-loop.js` 19/19；五线一致 | `8f53681` |

| 12-29 | 流程约定 | HP 要求以后改代码、迭代都自动更新到 GitHub，不用每次开口，并自动升级维护 skill | `shuati-dev-loop/SKILL.md` 步骤 7 升级为「创建 Git 提交并自动推送 GitHub」（回填哈希后直接 `git push origin main`，推前扫敏感文件、失败如实报告），核心原则与速查命令同步；`tests/dev-loop.js` 加「自动推送约定」与「GitHub 远端已配置」2 条断言；`project-facts.md` 与 `MEMORY.md` 固化长期授权 | `dev-loop.js` 21/21 全绿；本轮提交后立即实测自动推送 `origin/main` | `54f4ff9` |

| 12-29 | 刷题体验 | 反复出现、已经记烦的题还要一直排复习，想参考 Anki / 墨墨一键标「已记熟」不再出现 | 题目卡右上角（桌面与手机均靠右，模考/已作答隐藏）新增「✅ 已记熟」`#btn-familiar`：点一下清 `wrong`/`rev`、打 `familiar: true`、自动下一题，不记 seen/对错；`toast()` 补第 3 参 `action` 支持「↩ 撤销」按钮（`.toast-act` 必须 `pointer-events:auto`，父容器 `#toast-root` 是 `none`），误点可一键恢复原排程；`record()` 答错自动清 `familiar` 重新排错题；`familiar` 进 `normQ` 与 `mergeBackupQ` 并集，不进 `cleanShareQ` | `unit.js` 1704 项 / `v1840-e2e` 13/13（撤销、刷新保持、答错回炉、模考隐藏、手机端截图）/ 8 套回归全绿；桌面版已同步，线上/分享包待同步 | `94cb93e` |
| 12-29 | 今日页可视化 | HP 反馈「今日导航页的数据条、可视化不强、没数据、美观性不足」 | 今日主页重做：`#today-hero` 改渐变主视觉（白色高对比进度环 + 日期胶囊 + 白底主按钮），新增 `#today-kpis` 4 张关键数据卡（今日已刷 / 今日正确率 / 连续打卡 / 待复习，全部取 `S.log` 与 `todayPlan` 真实值），`#today-week` 从二元打卡格升级为 7 天刷题量柱状图（柱顶标数字、按最高值伸缩、今天描边、共刷/日均/最高汇总）；趋势图独立成卡移出主卡；手机端数据卡两列、柱图收紧间隙不溢出 | `unit.js` 1719 项 / `v1841-e2e` 12/12（渐变、数据卡、柱高 27~100%、空数据降级、手机端无溢出 + 桌面/手机截图）/ 7 套回归全绿；桌面版已同步，线上/分享包待同步 | `9650daa` |
| 12-29 | 云服务·修 bug | HP 反馈「云服务那个链接失效了，用完之后电脑端和手机端都导入不进去」 | 只读诊断确认 ECS 接口正常，根因在客户端：`SHARE_SEEN_KEY` 单条签名（分享编号 + 更新时间 + 题数）命中后静默跳过 + 手动 `pullSharePack()` 只认 `public-banks.json` 不认 `/?s=编号`。改为按分享编号分别记 seen（兼容旧单条字符串）、`autoDiscoverShare(force)` 支持一键重导（绕过 seen、按题干去重不动进度）、`#btn-cloud-reload`「🔄 重新载入当前分享题库」、新增 `shareApiUrlFromInput/shareIdFromInput/shareSeenMap/Get/Set/Clear/openSharePackModal/setCloudHint`，手动粘贴 `/?s=` 自动换算题库包地址，404 明确提示「分享链接已失效或已被删除」，`#cloud-hint` 常显状态与重导出口 | `unit.js` 1736 项 / `v1842-cloud-e2e` 15/15（本地 HTML 顶替 ECS 首页、真 ECS 接口，桌面+手机第一次/第二次/一键重导/手动粘贴/失效提示全绿且无 JS 报错）/ 回归 `v1841-e2e` 12/12 / `v1840-e2e` 13/13 / `v1839-e2e` 14/14 / `v1838-e2e` 13/13 / `v1833-e2e` 10/10 / `mobile-flow-e2e` 15/15 / `desktop-e2e` 15/15；桌面版已同步，线上/分享包/ECS 待同步 | `19d1e26` |
| 12-30 | 云服务·资料删除 | HP 要求「再加一个里面的资料增删的功能，目前是没有那个删除的功能」 | `shuati_server.py` 新增受管理口令保护的 `/api/inventory`、`/api/questions`、`/api/delete`（`scope=cat/bank/question` 三级删除）、`/api/trash`、`/api/trash/restore`；删除前自动快照到不可公开访问的 `trash/`（含 `.cfg.json` 分享配置，最多 10 份，恢复时保留当前口令），同步重排 `config.selected` 与 `shares[].cats` 并重建 `manifest.json`/`public-banks.json`；`admin.html` 新增「🗑️ 资料管理」逐级展开删除树与「🛟 误删找回」一键回滚 | `v1843-api-test.py` 19/19（含未授权 401、trash 403、越界与非法路径拦截）/ `v1843-admin-e2e.js` 11/11（真浏览器登录→三级删除→分享同步→回滚→手机无溢出）；仅服务端与管理台，不涉及客户端版本 | `4429ef8` |
| 12-30 | 云服务·整体优化 | HP 要求「再看一下这个云服务整体还需要再优化什么，你再优化一下」 | 复核发现三处高价值缺口并补齐：① `/api/upload` 覆盖前纳入同一套 10 份快照机制（原来只留 1 份 `banks.prev.json`），上传覆盖同名科目也能在管理台找回；② 分享列表加「🔍 测链接」按钮，真请求 `/manifest.json?s=` 标出有效题数 / 空链接 / 已失效；③ 合并上传前弹窗列出将被整科覆盖的同名科目，成功后提示已留快照，并刷新快照列表 | `v1843-api-test.py` 19/19 / `v1843-admin-e2e.js` 14/14（含链接自检、上传覆盖快照、merge 题数、手机无溢出）；仅服务端与管理台，不涉及客户端版本 | `4429ef8` |

## 手机端路线共识（HP 2026-12-24）
- **先自己考前用，用顺了再给别人** → 走 PWA（网页版加壳），暂不做小程序/原生 APP、不买服务器、不注册账号。
- 数据主本 = 电脑端 `index.html`；搬运通道 = 「⬇ 导出备份 JSON → 微信发给自己 → 手机导入/粘贴恢复」，已验证可跑通。
- `小程序版/` 与 `同步服务/` 保留为后续备选，等要分享给同学时再评估。

## 下一阶段待办（按优先级）

1. ~~**上线 v18.39**~~：已完成（2026-12-29，SW `v21`，四线 + ECS 一致 v18.39）。ECS 上 4 科 944 题、`autoLoad=false`、`selected=[0,1,2,3]` 原样保留，`/client.zip` v18.39。
2. ~~**上线 v18.38**~~：已完成（2026-12-29，SW `v20`，四线 + ECS 一致 v18.38）。
2. ~~**上线 v18.37**~~：已完成（2026-12-29，SW `v19`，四线 + ECS 一致 v18.37）。
2. ~~**上线 v18.36**~~：已完成（2026-12-29，SW `v18`，四线 + ECS 一致 v18.36）。
2. ~~**统一上线 v18.34 + v18.35**~~：已完成（2026-12-28，SW `v17`，四线 + ECS 一致 v18.35）。
2. ~~**上线 v18.29 + 重出分享包**~~：已完成（2026-12-26，SW `v11`，四线一致 v18.29，`share-pkg-e2e` 13/13）；HP 自有 ECS 已部署网页 + 管理台 + 3 科 784 题 `banks.json`。
3. ~~**上线 v18.28 + 重出分享包**~~：已完成（2026-12-26，SW `v10`，四线一致 v18.28，`share-pkg-e2e` 13/13）。
4. ~~**上线 v18.27 + 重出分享包**~~：已完成（2026-12-25，SW `v9`，四线一致 v18.27，`share-pkg-e2e` 13/13）。
5. **老题解析加粗**：现有题库解析无 `**` 标记，仅自动获得要点拆分与记忆卡；如需正文加粗需批量补标记或人工编辑。
6. ~~**上线与分享包同步**~~：已完成（2026-12-25，v18.15～v18.20 全部上线，分享包同步 v18.20）。
7. ~~**界面瘦身②③④ + 批次收尾**~~：已完成（v18.22～v18.25，含统一上线 / SW `v8` / 分享包 v18.25，四线一致）。
| 12-30 | 部署 | HP 同意「立即部署 ECS + 三处全同步」 | `.publish/index.html` 同步 v18.42、SW `v21`→`v22`；`workbuddy_sites_deploy` 重发 workbuddy.host（链接不变）；`node tools/build-share.js` + `zip-share.py 18.42` 重出分享包与 zip（SOP 版本号自动刷）；`aliyun_deploy.py` 上传 ECS 网页、新 `server.py`、`admin.html` 与 `/client.zip` v18.42 并重启 systemd，`banks.json`/`config.json` 与两条分享链接原样不动 | 线上 curl 核验 v18.42 / SW v22；ECS curl 核验 `APP_VER=18.42`、9 科、`shares` 785+2039、`selected=[0,1,8]` 原样、`/api/inventory` 401、`/trash/x.json` 403、`admin.html` 含资料管理/测链接/误删找回；`LIVE=1 v1842-cloud-e2e` 15/15、`share-pkg-e2e` 13/13、`dev-loop.js` 21/21；五线一致 | `8a39bcf` |
| 12-30 | 文档 | README 与线上 v18.42 严重脱节（仍写已撤的「学习统计」页与「多设备同步」） | 按 v18.42 实际功能重写 `README.md`：六页总览、今日页可视化、错题折叠/按章连刷/已记熟/顺藤摸瓜、模考错题回顾、每日存档与合并留进度、云服务多链接分发与资料三级删除/误删找回/链接自检，删掉过期章节并补常见坑；同步补齐进度表基线哈希与 `project-facts.md` 线上版本状态 | 功能项与 `index.html` 逐条核对；`dev-loop.js` 21/21 | `87c84c3` |
