#!/usr/bin/env node
/* 出题后自检：一条命令跑完两套知识
   ────────────────────────────────────────────────────────────────
   ① learning-diagnosis 的题库体检 —— 题型分布 / 解析是否只有结论没有方向 /
      参数变体簇。它回答「这份题库刷起来能练到什么」，不是「格式对不对」。
   ② shuati-duck 的格式校验 —— 答案越界、填空里的 /、题干重复、选项数…
      它回答「能不能干净导入」。

   为什么要包一层：这两件事以前靠我临时想起来。体检尤其容易漏——它抓过
   「308 题里 272 条解析只写结论缺方向」这种只有统计才看得见的问题。

   用法：
     node tools/bank-audit.js                       # 体检根目录所有题目 JSON
     node tools/bank-audit.js 某题库.json            # 只体检这一份
   退出码：0 全过 / 1 有红线错误 / 2 环境缺东西
*/
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const HOME = os.homedir();

/* ---------- 找脚本：用用户级 skill（单一事实来源，不复制逻辑） ---------- */
const AUDIT_PY = path.join(HOME, '.workbuddy', 'skills', 'learning-diagnosis', 'scripts', 'quiz_bank_audit.py');
const VALID_PY = path.join(HOME, '.workbuddy', 'skills', 'shuati-duck', 'scripts', 'validate_questions.py');

/* ---------- 找 python：PATH 里没有就退回 WorkBuddy 自带那份 ---------- */
function findPython() {
  const cands = ['python', 'python3',
    path.join(HOME, '.workbuddy', 'binaries', 'python', 'envs', 'default', 'Scripts', 'python.exe')];
  for (const c of cands) {
    try {
      execFileSync(c, ['-c', 'print(1)'], { stdio: 'ignore' });
      return c;
    } catch (e) { /* 下一个 */ }
  }
  return null;
}

/* ---------- 挑题库文件：认 {"cats":[...]} / {"questions":[...]} / 裸数组 ---------- */
function looksLikeBank(file) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    if (raw.length > 8 * 1024 * 1024) return false;
    const d = JSON.parse(raw);
    if (Array.isArray(d)) return d.length > 0 && d.every(x => x && typeof x === 'object' && (x.stem || x.question));
    if (d && Array.isArray(d.cats)) return d.cats.length > 0;
    if (d && Array.isArray(d.questions)) return d.questions.length > 0;
    return false;
  } catch (e) { return false; }
}

function pickFiles(argv) {
  const explicit = argv.slice(2).filter(a => !a.startsWith('-'));
  if (explicit.length) return explicit.map(f => path.resolve(f));
  return fs.readdirSync(ROOT)
    .filter(f => f.toLowerCase().endsWith('.json'))
    .map(f => path.join(ROOT, f))
    .filter(looksLikeBank);
}

/* ---------- 报告：把数字翻译成「该改什么」 ---------- */
function verdict(a) {
  const out = [];
  const n = a.total || 0;
  const obj = (a.by_type['单选'] || 0) + (a.by_type['多选'] || 0) + (a.by_type['判断'] || 0);
  const objPct = n ? Math.round(obj / n * 100) : 0;

  if (objPct >= 65) {
    out.push('⚠ 客观题 ' + objPct + '%：这类题库只练到「认得出答案」。' +
      '考前用它保分可以，但要冲高分得给每道客观题补一个动作——' +
      '单选：给每个错项找一个「改哪个条件它就变对」；判断：把错的那个词改对（这就是外延边界）。');
  } else {
    out.push('✓ 客观题 ' + objPct + '%：主客观比例健康，靠主观题能练到「说出来」。');
  }

  const miss = a.relation_missing || 0;
  const missPct = n ? Math.round(miss / n * 100) : 0;
  if (missPct >= 50) {
    out.push('⚠ ' + miss + '/' + n + ' 条解析（' + missPct + '%）没有关系词（变/越/随/依赖/影响…）：' +
      '多数是结论句，只给了「上料」缺「下料」。学生背下来也推不出变体题。' +
      '改法：给这些题补一句「X 变 → Y 怎么变」，别只写「答案是 3CB0H」。');
  } else {
    out.push('✓ 解析里带关系词的比例过得去（缺 ' + missPct + '%），能撑住变体题。');
  }

  const cl = a.clusters || [];
  const clN = cl.reduce((s, c) => s + (c.size || 0), 0);
  if (cl.length) {
    out.push('→ ' + cl.length + ' 个参数变体簇、覆盖 ' + clN + ' 题（' + Math.round(clN / n * 100) + '%）：' +
      '这些题只是 1 条规律的 n 个下料。当独立题刷 = 把 1 个知识学 n 遍都学不到。' +
      '按「正算 / 反算 / 换参数」三连做一遍，整簇作废即可不再看。');
  }
  const avg = a.avg_explanation_len || 0;
  if (avg < 25) out.push('⚠ 解析平均只有 ' + avg + ' 字：太短，多半只有结论。');
  return out;
}

function main() {
  for (const [p, name] of [[AUDIT_PY, 'learning-diagnosis 的题库体检脚本'],
                           [VALID_PY, 'shuati-duck 的格式校验脚本']]) {
    if (!fs.existsSync(p)) {
      console.error('✗ 找不到 ' + name + '：\n  ' + p +
        '\n  → 到「技能」里确认 learning-diagnosis / shuati-duck 已安装。');
      process.exit(2);
    }
  }
  const py = findPython();
  if (!py) { console.error('✗ 找不到 python，无法跑体检。'); process.exit(2); }

  const files = pickFiles(process.argv);
  if (!files.length) { console.error('没有可体检的题目 JSON。用法：node tools/bank-audit.js <题库.json>'); process.exit(2); }

  let bad = 0;
  for (const f of files) {
    const name = path.basename(f);
    console.log('\n' + '='.repeat(64));
    console.log(' ' + name);
    console.log('='.repeat(64));
    if (!fs.existsSync(f)) { console.log('  ✗ 文件不存在'); bad++; continue; }

    /* ① 格式红线（先跑：格式错了，体检的统计也没意义） */
    let fmtOk = true, fmtOut = '';
    try {
      fmtOut = execFileSync(py, [VALID_PY, f], { encoding: 'utf8' });
    } catch (e) {
      fmtOk = false;
      fmtOut = String((e.stdout || '') + (e.stderr || ''));
    }
    const tail = fmtOut.trim().split('\n').slice(-12).join('\n');
    console.log('\n[1] 格式校验 ' + (fmtOk ? '✅ 通过' : '❌ 有错'));
    if (tail) console.log(tail.replace(/^/gm, '    '));
    if (!fmtOk) bad++;

    /* ② 体检：它看的不是格式，是「刷起来能练到什么」 */
    const tmp = path.join(os.tmpdir(), 'duck-audit-' + process.pid + '.json');
    let a = null;
    try {
      execFileSync(py, [AUDIT_PY, f, '--json', tmp], { encoding: 'utf8' });
      a = JSON.parse(fs.readFileSync(tmp, 'utf8'));
    } catch (e) {
      console.log('\n[2] 题库体检  ✗ 跑不起来：' + (e.message || '').split('\n')[0]);
      bad++;
    } finally { try { fs.unlinkSync(tmp); } catch (e) {} }

    if (a) {
      const n = a.total || 0;
      const obj = (a.by_type['单选'] || 0) + (a.by_type['多选'] || 0) + (a.by_type['判断'] || 0);
      console.log('\n[2] 题库体检');
      console.log('    共 ' + n + ' 题，' + (a.groups || []).length + ' 个分组；客观题 ' +
        obj + '（' + Math.round(obj / n * 100) + '%），解析平均 ' + a.avg_explanation_len + ' 字');
      const t = Object.entries(a.by_type || {}).map(([k, v]) => k + ' ' + v).join(' / ');
      console.log('    题型：' + t);
      if ((a.clusters || []).length) {
        console.log('    变体簇 ' + a.clusters.length + ' 个：');
        a.clusters.slice(0, 6).forEach(c => console.log('      [' + c.size + '题] ' + String(c.sample).slice(0, 46)));
        if (a.clusters.length > 6) console.log('      …还有 ' + (a.clusters.length - 6) + ' 个');
      }
      console.log('\n[3] 该怎么改');
      verdict(a).forEach(l => console.log('    ' + l));
    }
  }
  console.log('\n' + '─'.repeat(64));
  console.log(bad ? '结果：' + bad + ' 份有问题（格式红线必须改；体检里的 ⚠ 是建议）'
                  : '结果：全部通过');
  process.exit(bad ? 1 : 0);
}

main();
