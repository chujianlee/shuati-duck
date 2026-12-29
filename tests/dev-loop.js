/**
 * 刷题鸭 · 单问题闭环流程有效测试
 * 运行：node tests/dev-loop.js
 *
 * 验证的不是「文件存在」这种空转，而是这套流程能真正约束开发：
 *  ① 阶段门禁脚本 check_stage.py 全绿；
 *  ② 版本三线一致（index.html / 桌面版 / 进度记忆基线 / 单测断言）；
 *  ③ 进度记忆流水表可解析、列数一致，后续追加不会破格式；
 *  ④ skill 闭环步骤 1..8 齐全且顺序正确；
 *  ⑤ Git 仓库健康、可正常读取 HEAD。
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PY = 'C:/Users/HP/.workbuddy/binaries/python/envs/default/Scripts/python.exe';
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '  → ' + extra : '')); }
};
const eq = (name, a, b) => ok(name, a === b, '实际 ' + JSON.stringify(a) + '，期望 ' + JSON.stringify(b));

console.log('\n── 单问题闭环流程门禁 ──');
{
  let out = '', gateOk = true;
  try {
    out = execFileSync(PY, ['.workbuddy/skills/shuati-dev-loop/scripts/check_stage.py'],
      { cwd: ROOT, encoding: 'utf8' });
  } catch (e) {
    out = String((e && e.stdout) || '');
    gateOk = false;
  }
  ok('check_stage.py 无失败项', gateOk && out.indexOf('❌') < 0 && /0 失败/.test(out),
    (out.match(/❌[^\n]*/g) || []).join(' / '));
  ok('check_stage.py 检查项 > 10', (out.match(/✅/g) || []).length > 10,
    '通过 ' + (out.match(/✅/g) || []).length + ' 项');
}

console.log('\n── 版本四线一致 ──');
{
  const html = read('index.html'), desk = read('桌面版/刷题鸭.html');
  const prog = read('.workbuddy/memory/DEV_PROGRESS.md'), unit = read('tests/unit.js');
  const ver = (html.match(/const APP_VER = '(\d+\.\d+)'/) || [])[1];
  const dVer = (desk.match(/const APP_VER = '(\d+\.\d+)'/) || [])[1];
  eq('桌面版版本 = index.html', dVer, ver);
  ok('进度记忆基线含当前版本', prog.split('## 进度流水')[0].indexOf('v' + ver) >= 0, 'v' + ver);
  ok('单测版本号断言 = 当前版本',
    unit.indexOf("const APP_VER = '" + ver.replace('.', '\\.') + "'") >= 0, 'v' + ver);
  ok('APP_VER_LOG 首条 = 当前版本',
    new RegExp("\\{ v: '" + ver.replace('.', '\\.') + "'").test(html));
}

console.log('\n── 进度记忆可解析 ──');
{
  const prog = read('.workbuddy/memory/DEV_PROGRESS.md');
  const rows = prog.split(/\r?\n/).filter(l => /^\|\s*\d{2}-\d{2}\s*\|/.test(l));
  ok('流水表至少有 5 条记录', rows.length >= 5, String(rows.length) + ' 条');
  const cols = rows.map(l => l.split('|').length);
  ok('每条流水列数一致（可安全追加）', cols.every(c => c === cols[0]), cols.join(','));
  ok('每条流水都有提交哈希或待提交标记',
    rows.every(l => /`[0-9a-f]{7}`/.test(l) || /待提交/.test(l)));
  ok('存在下一阶段待办清单', /## 下一阶段待办/.test(prog) && /手机端/.test(prog));
}

console.log('\n── skill 闭环完整性 ──');
{
  const sk = read('.workbuddy/skills/shuati-dev-loop/SKILL.md');
  const loopSec = sk.split('## 闭环步骤')[1].split('## ')[0];
  const steps = (loopSec.match(/^\d+\. \*\*/gm) || []).map(s => parseInt(s, 10));
  eq('闭环步骤 1..8 齐全且顺序正确', steps.join(','), '1,2,3,4,5,6,7,8');
  ok('明确禁止重复初始化 Git', /不重复初始化 Git/.test(sk));
  ok('明确禁止 git add -A', /不 `git add -A`/.test(sk));
  ok('明确测试全绿才提交', /测试全绿才提交/.test(sk));
  ok('明确每阶段完善 skill', /每个阶段任务完成后完善本 skill/.test(sk));
  ok('明确每轮提交后自动推送 GitHub', /每轮提交后自动推送 GitHub/.test(sk) && /git push origin main/.test(sk));
  ok('引用了 project-facts.md 与 check_stage.py',
    /references\/project-facts\.md/.test(sk) && /scripts\/check_stage\.py/.test(sk));
}

console.log('\n── Git 仓库健康 ──');
{
  const head = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  const branch = execFileSync('git', ['branch', '--show-current'], { cwd: ROOT, encoding: 'utf8' }).trim();
  const count = Number(execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim());
  ok('HEAD 可读', /^[0-9a-f]{7,}$/.test(head), head);
  eq('当前分支 main', branch, 'main');
  ok('提交历史完整（≥ 90 次）', count >= 90, String(count));
  let origin = '';
  try { origin = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: ROOT, encoding: 'utf8' }).trim(); } catch (e) {}
  ok('GitHub 公开远端已配置', /github\.com\/chujianlee\/shuati-duck/.test(origin), origin || '无 origin');
}

console.log('\n' + '='.repeat(44));
console.log(fail ? `>>> ${fail} 项失败 / 共 ${pass + fail} 项` : `>>> 全部通过（${pass} 项）`);
console.log('='.repeat(44));
process.exit(fail ? 1 : 0);
