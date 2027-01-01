---
name: shuati-dev-loop
description: 刷题鸭项目的单问题闭环开发流程。当用户在本项目提出任何问题修复、功能添加或体验优化，或要求「继续开发 / 优化一下 / 解决一下 / 初始化 Git / 记录进度」时使用。强制一次只解决一个独立问题，按「改代码 → 加有效测试 → 跑测试 → 写进度记忆 → Git 提交并自动推送 GitHub → 完善本 skill」的顺序闭环，禁止把多个问题混进一次提交。
agent_created: true
---

# 刷题鸭 · 单问题闭环开发流程

## 何时使用

在本工作区（`刷题软件/`）开展任何开发任务时加载本技能：修 bug、加功能、体验优化、工程化改造、部署前准备。

## 核心原则（不可违背）

1. **一次只解决一个问题**。用户一口气提了多件事时，拆成独立问题排队，逐条闭环；不得在一次提交里夹带多个无关问题。
2. **每个问题必须配有效测试**。测试要真正断言本次改动的行为，不能是「文件存在」这类空转；既有 `tests/unit.js` 加用例，流程/工程类改动加 `tests/dev-loop.js` 或对应 e2e。
3. **测试全绿才提交**。单测不绿或出现无法解释的 e2e 失败，禁止提交。
4. **每次完成都写进度记忆**。向 `.workbuddy/memory/DEV_PROGRESS.md` 追加一行，**只增不覆**；同时按项目约定更新当日日志与 `MEMORY.md` 的迭代状态。
5. **每个阶段任务完成后完善本 skill**。把本轮新踩的坑、新验证手法、新约定写回 `references/project-facts.md` 或 `SKILL.md`。
6. **不重复初始化 Git**；本仓库已存在，提交走 `git add <具体文件> && git commit`，不 `git add -A`（根目录有大量用户自有题库文件）。**每轮提交后自动推送 GitHub**（HP 2026-12-29 已授权长期生效，无需逐次询问；远端 `chujianlee/shuati-duck` 公开，推送前必做敏感扫描，失败要如实报告）。

## 闭环步骤

按顺序执行，每步不可跳过：

1. **锁定一个问题**：用一句话写清「改前 → 改后」与验收标准。若用户未指定下一个问题，从 `.workbuddy/memory/DEV_PROGRESS.md` 的待办里选一个，或先问用户。
2. **定位与改动**：先 Grep/Read 定位相关函数，再做最小必要改动。涉及 `S` 顶层字段必须同步补 `load()` 白名单**和 `applyBackupObject()` 的重置对象**；涉及覆盖式恢复入口必须过 `confirmBackupOverwrite()`；涉及 `APP_VER` 必须 +1 并更新 `APP_VER_LOG`；改 HTML 大块后必看实机截图（单测测不到 HTML 结构）。
3. **加有效测试**：
   - 主程序改动 → 在 `tests/unit.js` 末尾新增对应 group，断言具体行为；
   - 流程/仓库/记忆/skill 改动 → 在 `tests/dev-loop.js` 新增断言。
4. **跑测试**：
   - `node tests/unit.js`（当前 1812 项，必须全绿）
   - `node tests/dev-loop.js`（闭环门禁，必须全绿）
   - 涉及 UI/交互时跑对应 `.workbuddy/tmp/*-e2e.js` 真浏览器回归，并至少看一次截图。
5. **同步桌面版**：改完 `index.html` 必跑 `node tools/build-desktop.js`（别手动复制）。涉及线上部署时改 `.publish/sw.js` 的 `CACHE` 版本 +1，且部署前须征得 HP 同意。
6. **写进度记忆**：向 `.workbuddy/memory/DEV_PROGRESS.md` 追加一行（日期 / 阶段 / 解决的问题 / 主要改动 / 测试 / 提交），并写当日日志 `.workbuddy/memory/YYYY-MM-DD.md`。
7. **创建 Git 提交并自动推送 GitHub**：`git add <本轮具体文件>` 后提交，commit message 说清「解决什么问题 + 测试数量」。提交哈希回填到第 6 步的进度表（回填本身也提交）。**随后直接 `git push origin main`，不用再问 HP**——推送前扫一眼 `git status --short` 与 `git ls-files | grep -iE 'apikey\.local|备份|找回|token'`，确认没把真 Key 或私人题库带进去；本机 github.com 需走仓库已配的 `http.proxy=http://127.0.0.1:7897`，凭据由 GCM 缓存。push 失败（代理/网络/凭据）如实报告并停在该步，不假装成功。
8. **完善本 skill**：检查 `references/project-facts.md` 是否需要补本轮踩坑或新验证手法；若流程本身有调整，同步改 `SKILL.md`。

## 验证命令速查

```bash
node tests/unit.js          # 主程序单测
node tests/dev-loop.js      # 闭环流程门禁
node tools/build-desktop.js # 桌面版同步
node tools/build-share.js   # 分享包（需 HP 同意后）
git push origin main        # 每轮提交后自动推送 GitHub（已长期授权）
```

## 资源

- `references/project-facts.md`：项目硬性约定、数据模型、踩坑清单与 e2e 用法（改代码前先读）。
- `scripts/check_stage.py`：阶段闭环完整性检查（Git / skill / 进度记忆 / 版本一致性）。
