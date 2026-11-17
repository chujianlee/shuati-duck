/* 把「Markdown 试卷」转成刷题鸭能直接导入的 {"cats":[...]} JSON。
   典型来源：让 AI 把拍下来的试卷整理成文字后贴出来的那种格式。

   支持的源文本格式（标记必须逐字一致）：
     ## 第一套：教学论与教学原则（共39题）      ← 每个「## 第X套：名称（共N题）」= 一个题库
     **第1题**
     **题目**：题干……
     **选项**：
     A. xxx
     B. xxx
     C. xxx
     D. xxx
     **正确答案：** C 暗示教学法          ← 只取开头的字母
     **详细解析**：……                    ← 可多行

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

const raw = fs.readFileSync(IN, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');

/* ---------- 按「套」切 ---------- */
const secRe = /^##\s*第[一二三四五六七八九十\d]+套[：:]\s*(.+?)（共\s*(\d+)\s*题）\s*$/gm;
const marks = [];
let m;
while ((m = secRe.exec(raw))) marks.push({ name: m[1].trim(), expect: Number(m[2]), at: m.index, end: m.index + m[0].length });
if (!marks.length) {
  console.error('没识别出「## 第X套：…（共N题）」这样的标题，检查源文本格式');
  process.exit(1);
}

const problems = [];
const cats = [];
let total = 0;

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
    let stem = '', ans = '', exp = '', opts = [], mode = '';
    for (const ln of lines) {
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
      if (mode === 'stem') stem += ln;      // 题干/解析被换行拆开时拼回去，别丢字
      else if (mode === 'exp') exp += ln;
    }

    const letter = (ans.match(/^([A-F])/) || [])[1] || '';
    // 「选项缺失」这类占位是原文残缺（原题本来只有三个选项），剔掉即可
    opts = opts.filter(t => !/^选项缺失$/.test(t));

    const bad = [];
    if (!stem) bad.push('缺题干');
    if (!letter) bad.push('答案不是字母');
    if (!opts.length) bad.push('没解析出选项');
    if (letter && opts[letter.charCodeAt(0) - 65] === undefined) bad.push('答案字母超出选项范围(' + letter + '/' + opts.length + '个选项)');
    if (!exp) bad.push('缺解析');
    if (bad.length) problems.push(sec.name + ' 第' + hit[i].no + '题：' + bad.join('、'));

    questions.push({
      type: 'single',
      stem: stem,
      options: opts,
      answer: letter || 'A',
      explanation: exp,
      tags: [COURSE, sec.name],
      difficulty: 3,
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
let optBad = 0;
cats.forEach(c => c.questions.forEach(q => {
  dist[q.answer] = (dist[q.answer] || 0) + 1;
  if (q.options.length !== 4) optBad++;
}));

fs.writeFileSync(OUT, JSON.stringify({ name: COURSE, cats: cats }, null, 2), 'utf8');

console.log('每套题数：');
cats.forEach(c => console.log('  ' + c.cat + '  ' + c.questions.length + ' 题'));
console.log('合计：' + total + ' 题');
console.log('答案分布：' + JSON.stringify(dist));
console.log('选项不是 4 个的题：' + optBad + ' 道');
console.log('重复题：' + (dup.length ? '\n  ' + dup.join('\n  ') : '无'));
console.log('问题：' + (problems.length ? '\n  ' + problems.join('\n  ') : '无'));
console.log('输出：' + OUT + '（' + Math.round(fs.statSync(OUT).size / 1024) + ' KB）');
if (problems.length) process.exit(2);
