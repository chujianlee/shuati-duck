/* 把「Markdown 试卷」转成刷题鸭能直接导入的 {"cats":[...]} JSON。
   典型来源：让 AI 把拍下来的试卷 / 复习提纲整理成文字后贴出来的那种格式。

   支持的源文本格式（标记必须逐字一致）：
     ## 第一套：教学论与教学原则（共39题）      ← 每个「## 第X套/章：名称（共N题）」= 一个题库
     **第1题**
     **类型**：单选                              ← 可省略，默认单选；也可写 多选/判断/填空/简答
     **题目**：题干……
     **选项**：                                  ← 单选/多选才需要
     A. xxx
     B. xxx
     C. xxx
     D. xxx
     **正确答案：** C 暗示教学法                 ← 单选只取开头字母；多选写 ABD / A,B,D
     **详细解析**：……                            ← 可多行

   各题型的「正确答案」写法：
     单选   C
     多选   ABD 或 A,B,D 或 A、B、D
     判断   T / F（也认 对/错/正确/错误/√/×）
     填空   多个空用 | 分隔，同一个空的多写法用 / 分隔
            例：**正确答案：** 12 | 1
            例：**正确答案：** 定时器0/计数器0 | 65536
     简答   参考答案正文（可多行，会被拼成一段）

   用法：
     node tools/md-to-bank.js 试卷.txt                 # 输出 试卷.json（同目录）
     node tools/md-to-bank.js 试卷.txt 输出.json
     node tools/md-to-bank.js 试卷.txt 输出.json 课程名  # 覆盖顶层题库名前缀（默认沿用文件名）

   它会顺手体检并把重复题列出来（重复题在导入时会被刷题鸭自动跳过，无需手改）。
*/
const fs = require('fs');
const path = require('path');

const IN = process.argv[2];
if (!IN || !fs.existsSync(IN)) {
  console.error('用法：node tools/md-to-bank.js <源文本.txt> [输出.json] [课程名]');
  process.exit(1);
}
const OUT = process.argv[3] || IN.replace(/\.[^.]+$/, '') + '.json';
const COURSE = (process.argv[4] || path.basename(OUT).replace(/\.[^.]+$/, '')).trim();
// 可选：打散单选正确答案的落点，避免清一色 B（记忆位置而不是记知识）
const BALANCE = process.argv.includes('--balance');

const raw = fs.readFileSync(IN, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');

/* ---------- 题型别名 ---------- */
const TYPE_ALIAS = {
  '单选': 'single', single: 'single', '单选题': 'single',
  '多选': 'multiple', multiple: 'multiple', '多选题': 'multiple',
  '判断': 'judge', judge: 'judge', '判断题': 'judge',
  '填空': 'blank', blank: 'blank', '填空题': 'blank',
  '简答': 'essay', essay: 'essay', '问答题': 'essay', '简答题': 'essay'
};
const hasOpts = t => t === 'single' || t === 'multiple';

/* ---------- 按「套 / 章」切 ---------- */
const secRe = /^##\s*(?:(第[一二三四五六七八九十百\d]+[套章])[：:]\s*)?(.+?)（共\s*(\d+)\s*题）\s*$/gm;
const marks = [];
let m;
while ((m = secRe.exec(raw))) {
  // 「第1章：单片机技术概述」→ 题库名带章号；「第一套：教学论」或无编号标题 → 只用名字
  const name = m[1] ? (/章$/.test(m[1]) ? m[1] + ' ' + m[2].trim() : m[2].trim()) : m[2].trim();
  marks.push({ name: name, expect: Number(m[3]), at: m.index, end: m.index + m[0].length });
}
if (!marks.length) {
  console.error('没识别出「## 第X套：…（共N题）」这样的标题，检查源文本格式');
  process.exit(1);
}

const problems = [];
const cats = [];
let total = 0;

/* 判断题答案归一化 */
function normJudge(s) {
  const t = String(s || '').trim().toLowerCase();
  if (/^(t|true|1|yes|y|正确|对|是|√|✓)$/.test(t)) return 'T';
  if (/^(f|false|0|no|n|错误|错|否|×|x|✗)$/.test(t)) return 'F';
  return '';
}
/* 多选答案 → 字母数组 */
function normMulti(s) {
  const arr = String(s || '').toUpperCase().match(/[A-F]/g) || [];
  return [...new Set(arr)];
}

marks.forEach((sec, si) => {
  const body = raw.slice(sec.end, si + 1 < marks.length ? marks[si + 1].at : raw.length);
  const hit = [];
  const qRe = /^\*\*第\s*(\d+)\s*题\*\*\s*$/gm;
  let q;
  while ((q = qRe.exec(body))) hit.push({ no: Number(q[1]), at: q.index, end: q.index + q[0].length });

  const questions = [];
  for (let i = 0; i < hit.length; i++) {
    const text = body.slice(hit[i].end, i + 1 < hit.length ? hit[i + 1].at : body.length);
    const lines = text.split('\n').map(s => s.trim()).filter(s => s && s !== '---');
    let stem = '', ans = '', exp = '', opts = [], mode = '', typeRaw = '';
    for (const ln of lines) {
      if (/^\*\*类型\*\*[：:]/.test(ln)) { typeRaw = ln.replace(/^\*\*类型\*\*[：:]\s*/, '').trim(); mode = ''; continue; }
      if (/^\*\*题目\*\*[：:]/.test(ln)) { stem = ln.replace(/^\*\*题目\*\*[：:]\s*/, ''); mode = 'stem'; continue; }
      if (/^\*\*选项\*\*[：:]?$/.test(ln)) { mode = 'opt'; continue; }
      if (/^\*\*正确答案[：:]?\*\*/.test(ln) || /^\*\*正确答案[：:]/.test(ln)) {
        ans = (ln.replace(/^\*\*正确答案[：:]?\*\*[：:]?\s*/, '') || '').trim();
        mode = 'ans'; continue;
      }
      if (/^\*\*详细解析\*\*[：:]/.test(ln)) { exp = ln.replace(/^\*\*详细解析\*\*[：:]\s*/, ''); mode = 'exp'; continue; }
      if (mode === 'opt') {
        const om = ln.match(/^([A-F])[.、．]\s*(.+)$/);
        if (om) { opts.push(om[2].trim()); continue; }
      }
      if (mode === 'stem') stem += ln;                        // 题干被换行拆开时拼回去，别丢字
      else if (mode === 'ans') ans += (typeRaw && TYPE_ALIAS[typeRaw] === 'essay' ? ln : ''); // 简答参考答案可多行
      else if (mode === 'exp') exp += ln;
    }

    const type = TYPE_ALIAS[typeRaw] || 'single';
    const letter = (ans.match(/^([A-F])/) || [])[1] || '';
    // 「选项缺失」这类占位是原文残缺（原题本来只有三个选项），剔掉即可
    let options = opts.filter(t => !/^选项缺失$/.test(t));
    if (!hasOpts(type)) options = [];

    let answer;
    if (type === 'single') answer = letter;
    else if (type === 'multiple') answer = normMulti(ans);
    else if (type === 'judge') answer = normJudge(ans);
    else if (type === 'blank') answer = String(ans).split('|').map(s => s.trim()).filter(Boolean);
    else answer = String(ans).trim();

    const bad = [];
    if (!stem) bad.push('缺题干');
    if (!exp) bad.push('缺解析');
    if (type === 'single') {
      if (!letter) bad.push('答案不是字母');
      if (!options.length) bad.push('没解析出选项');
      if (letter && options[letter.charCodeAt(0) - 65] === undefined) bad.push('答案字母超出选项范围(' + letter + '/' + options.length + '个选项)');
    } else if (type === 'multiple') {
      if (!options.length) bad.push('没解析出选项');
      if (!answer.length) bad.push('答案是空的');
      else if (answer.some(a => options[a.charCodeAt(0) - 65] === undefined)) bad.push('答案字母超出选项范围(' + answer.join('') + '/' + options.length + '个选项)');
      else if (answer.length < 2) bad.push('多选题正确答案只有 1 个');
    } else if (type === 'judge') {
      if (!answer) bad.push('判断题答案不是 T/F');
    } else if (type === 'blank') {
      if (!answer.length) bad.push('填空答案为空');
    } else if (type === 'essay') {
      if (!answer) bad.push('简答参考答案为空');
    }
    if (bad.length) problems.push(sec.name + ' 第' + hit[i].no + '题：' + bad.join('、'));

    questions.push({
      type: type,
      stem: stem,
      options: options,
      answer: type === 'single' && !answer ? 'A' : answer,
      explanation: exp,
      tags: [COURSE, sec.name],
      difficulty: type === 'essay' ? 4 : (type === 'blank' || type === 'multiple' ? 4 : 3),
      // 只写题号：tags 已把课程+章节说全，再写全名每题会多一枚重复芯片
      source: '第' + hit[i].no + '题'
    });
  }

  if (questions.length !== sec.expect) {
    problems.push(sec.name + '：标题写共 ' + sec.expect + ' 题，实际解析出 ' + questions.length + ' 题');
  }
  total += questions.length;
  cats.push({ cat: sec.name, questions: questions });
});

/* ---------- 可选：打散单选正确答案的落点 ----------
   AI 写的题库常出现"答案清一色 B"，做题时容易靠位置记忆。
   这里只交换选项的位置（内容不动），把答案字母拉成近似均分。 */
function balanceSingle(cats) {
  const qs = [];
  cats.forEach(c => c.questions.forEach(q => { if (q.type === 'single') qs.push(q); }));
  const n = qs.length;
  if (n < 8) return null;
  const base = Math.floor(n / 4), rem = n - base * 4;
  const want = { A: base, B: base, C: base, D: base };
  'ABCD'.slice(0, rem).split('').forEach(L => { want[L]++; });
  const cnt = { A: 0, B: 0, C: 0, D: 0 };
  qs.forEach(q => { cnt[q.answer] = (cnt[q.answer] || 0) + 1; });
  let moved = 0;
  for (const q of qs) {
    const cur = q.answer;
    if (!cnt[cur] || cnt[cur] <= want[cur]) continue;
    let pick = '';
    for (const L of ['A', 'B', 'C', 'D']) { if (cnt[L] < want[L]) { pick = L; break; } }
    if (!pick) break;
    const i = cur.charCodeAt(0) - 65, j = pick.charCodeAt(0) - 65;
    if (q.options[j] === undefined) continue;
    const t = q.options[i]; q.options[i] = q.options[j]; q.options[j] = t;
    q.answer = pick; cnt[cur]--; cnt[pick]++; moved++;
  }
  return { moved, cnt };
}
const bal = BALANCE ? balanceSingle(cats) : null;

/* ---------- 重复题（导入时会被自动跳过，这里只报告） ---------- */
const key = s => String(s || '').replace(/[\s，。？、；：（）“”"'’‘]/g, '').slice(0, 60);
const seen = new Map();
const dup = [];
let n = 0;
cats.forEach(c => c.questions.forEach(q => {
  n++;
  const k = key(q.stem);
  if (seen.has(k)) dup.push('「' + q.stem.slice(0, 24) + '…」' + seen.get(k) + ' ↔ ' + c.cat + ' 第' + n + '道');
  else seen.set(k, c.cat + ' 第' + n + '道');
}));

const dist = {};
const typ = {};
let optBad = 0;
cats.forEach(c => c.questions.forEach(q => {
  typ[q.type] = (typ[q.type] || 0) + 1;
  if (q.type === 'single') dist[q.answer] = (dist[q.answer] || 0) + 1;
  if (hasOpts(q.type) && q.options.length !== 4) optBad++;
}));

fs.writeFileSync(OUT, JSON.stringify({ name: COURSE, cats: cats }, null, 2), 'utf8');

console.log('每套题数：');
cats.forEach(c => console.log('  ' + c.cat + '  ' + c.questions.length + ' 题'));
console.log('合计：' + total + ' 题（' + Object.keys(typ).map(t => t + ' ' + typ[t]).join(' / ') + '）');
console.log('单选答案分布：' + JSON.stringify(dist) + (bal ? '（已打散，移动了 ' + bal.moved + ' 道）' : ''));
if (bal) console.log('打散后分布：' + JSON.stringify(bal.cnt));
console.log('选项不是 4 个的题：' + optBad + ' 道');
console.log('重复题：' + (dup.length ? '\n  ' + dup.join('\n  ') : '无'));
console.log('问题：' + (problems.length ? '\n  ' + problems.join('\n  ') : '无'));
console.log('输出：' + OUT + '（' + Math.round(fs.statSync(OUT).size / 1024) + ' KB）');
if (problems.length) process.exit(2);
