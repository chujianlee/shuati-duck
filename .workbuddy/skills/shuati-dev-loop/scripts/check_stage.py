#!/usr/bin/env python3
"""刷题鸭 · 单问题闭环阶段完整性检查

用法：python .workbuddy/skills/shuati-dev-loop/scripts/check_stage.py
返回 0 = 全部通过，1 = 有缺失。
"""
import os
import re
import subprocess
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', '..'))
errs = []
oks = []


def check(name, cond, detail=''):
    (oks if cond else errs).append((name, detail))


def read(rel):
    p = os.path.join(ROOT, rel)
    return open(p, encoding='utf-8').read() if os.path.isfile(p) else None


# 1) Git 仓库已初始化且有提交历史
git_dir = os.path.join(ROOT, '.git')
check('Git 仓库已初始化', os.path.isdir(git_dir) or os.path.isfile(git_dir))
try:
    head = subprocess.check_output(['git', 'rev-parse', '--short', 'HEAD'], cwd=ROOT,
                                   stderr=subprocess.DEVNULL, text=True).strip()
    check('Git 有提交历史', bool(head), head)
except Exception as e:
    check('Git 有提交历史', False, str(e))

# 2) skill 结构与 frontmatter
skill_md = read('.workbuddy/skills/shuati-dev-loop/SKILL.md')
check('skill SKILL.md 存在', skill_md is not None)
if skill_md:
    fm = skill_md.split('---', 2)[1] if skill_md.startswith('---') and skill_md.count('---') >= 2 else ''
    check('frontmatter 含 name', bool(re.search(r'^name:\s*\S+', fm, re.M)))
    check('frontmatter 含 description', bool(re.search(r'^description:\s*\S+', fm, re.M)))
    check('frontmatter 含 agent_created: true', bool(re.search(r'^agent_created:\s*true', fm, re.M)))
    for kw in ['一次只解决一个问题', '有效测试', 'DEV_PROGRESS.md', 'Git 提交']:
        check(f'SKILL.md 含「{kw}」', kw in skill_md)
check('references/project-facts.md 存在', read('.workbuddy/skills/shuati-dev-loop/references/project-facts.md') is not None)

# 3) 进度追踪记忆
prog = read('.workbuddy/memory/DEV_PROGRESS.md')
check('进度追踪记忆存在', prog is not None)
if prog:
    check('进度记忆含流水表', '| 日期 | 阶段 |' in prog and '## 进度流水' in prog)
    check('进度记忆含待办', '## 下一阶段待办' in prog)

# 4) 版本一致性
html = read('index.html') or ''
desk = read('桌面版/刷题鸭.html') or ''
m_html = re.search(r"const APP_VER = '(\d+\.\d+)'", html)
m_desk = re.search(r"const APP_VER = '(\d+\.\d+)'", desk)
ver = m_html.group(1) if m_html else ''
check('index.html 有 APP_VER', bool(ver), ver)
check('桌面版版本与 index.html 一致', bool(m_desk and m_desk.group(1) == ver),
      (m_desk.group(1) if m_desk else '无') + ' vs ' + ver)
if prog and ver:
    check('进度记忆基线与当前版本一致', f'v{ver}' in prog.split('## 进度流水')[0], 'v' + ver)

# 5) 测试脚本存在
check('tests/unit.js 存在', read('tests/unit.js') is not None)
check('tests/dev-loop.js 存在', read('tests/dev-loop.js') is not None)

for name, detail in oks:
    print('  ✅ ' + name + (('  ' + detail) if detail else ''))
for name, detail in errs:
    print('  ❌ ' + name + (('  → ' + detail) if detail else ''))
print(f'\n阶段闭环检查：{len(oks)} 通过 / {len(errs)} 失败')
sys.exit(1 if errs else 0)
