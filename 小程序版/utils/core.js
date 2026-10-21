/* 刷题鸭 · 小程序版 核心逻辑（纯函数，不依赖小程序 API，可在 node 里直接单测）
   数据模型与网页版 index.html 完全一致，JSON 两端互导不用转换。 */
const INTERVALS = [1, 2, 4, 7, 15, 30];   // 艾宾浩斯间隔（天）
const TYPES = { single: '单选', multiple: '多选', judge: '判断', blank: '填空', essay: '简答' };
const DEFAULT_CAT = '未分类';

const uid = () => Math.random().toString(36).slice(2, 10);
const pad2 = n => String(n).padStart(2, '0');
const fmtDay = d => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
const today = () => fmtDay(new Date());
// 全程本地日历，不经过 UTC：否则「1 天后复习」会排到今天，曲线失效
function dayAdd(d, n) {
  let t = new Date(String(d) + 'T00:00:00');
  if (isNaN(t.getTime())) t = new Date();
  t.setDate(t.getDate() + Number(n || 0));
  return fmtDay(t);
}
const stemKey = s => String(s || '').replace(/\s/g, '').toLowerCase();

/* ---------- 题目规范化 ---------- */
function normQ(q) {
  q = q || {};
  const type = TYPES[q.type] ? q.type : 'single';
  const raw = (q.answer === undefined || q.answer === null) ? '' : q.answer;
  let ans;
  if (type === 'blank') {
    ans = Array.isArray(raw) ? raw.map(x => String(x == null ? '' : x).trim()).filter(Boolean)
      : (String(raw).trim() ? [String(raw).trim()] : []);
  } else if (type === 'multiple') {
    ans = Array.isArray(raw) ? raw.map(x => String(x).trim().toUpperCase()).filter(Boolean)
      : String(raw).toUpperCase().split(/[^A-Z]+/).filter(Boolean);
  } else if (type === 'judge') {
    let a = String(raw).trim().toUpperCase();
    if (a === 'TRUE' || a === '对' || a === '正确' || a === 'T') a = 'T';
    else if (a === 'FALSE' || a === '错' || a === '错误' || a === 'F') a = 'F';
    else a = '';
    ans = a;
  } else {
    ans = String(raw).trim();
  }
  return {
    id: q.id || uid(), type: type, stem: String(q.stem || '').trim(),
    options: Array.isArray(q.options) ? q.options.map(String) : (type === 'judge' ? ['正确', '错误'] : []),
    answer: ans, explanation: String(q.explanation || ''),
    tags: Array.isArray(q.tags) ? q.tags : [],
    difficulty: +q.difficulty || 3, source: String(q.source || ''),
    needAnswer: !!q.needAnswer, star: !!q.star, bad: !!q.bad,
    st: Object.assign({ seen: 0, ok: 0, no: 0, last: 0 }, q.st || {}),
    wrong: q.wrong || null, rev: q.rev || null
  };
}

/* ---------- 判分 ---------- */
function gradeChoice(q, picked) {
  const std = Array.isArray(q.answer) ? q.answer.slice().sort().join('') : String(q.answer || '');
  const got = Array.isArray(picked) ? picked.slice().sort().join('') : String(picked || '');
  return { ok: !!std && std === got };       // 答案为空（待补充）一律判错
}
// 同一个空可能多种写法，用 / 分隔；纯数字片段（1/2、2024/10/12）不拆
function splitAlts(raw) {
  const s = String(raw == null ? '' : raw);
  if (s.indexOf('/') < 0) return [s];
  const parts = s.split('/').map(x => x.trim()).filter(Boolean);
  if (parts.length < 2) return [s];
  if (parts.some(p => p.length < 2)) return [s];
  if (parts.every(p => /^\d+$/.test(p))) return [s];
  return parts;
}
function gradeBlank(q, inputs) {
  const std = Array.isArray(q.answer) ? q.answer : [q.answer];
  const norm = s => String(s == null ? '' : s).toLowerCase().replace(/[\s，,。、.()（）]/g, '');
  let allOk = true; const detail = [];
  for (let i = 0; i < inputs.length; i++) {
    const exp = std[i] == null ? '' : std[i];
    const alts = splitAlts(exp).map(norm);
    const u = norm(inputs[i]);
    const ok = alts.some(a => a && (u === a ||
      (a.length >= 2 && u.length >= 2 && a.length - u.length <= 1 && a.indexOf(u) >= 0)));
    if (!ok) { allOk = false; detail.push('空' + (i + 1) + ' 应为「' + String(exp).split('/')[0] + '」'); }
  }
  return { ok: allOk, detail: detail.join('；') };
}
function grade(q, picked) {
  if (q.type === 'blank') return gradeBlank(q, Array.isArray(picked) ? picked : [picked]);
  return gradeChoice(q, picked);
}
function fmtAnswer(q) {
  if (q.type === 'judge') return q.answer === 'T' ? '正确' : '错误';
  if (Array.isArray(q.answer)) return q.type === 'blank' ? q.answer.join('　|　') : q.answer.join('、');
  return String(q.answer || '未设置');
}

/* ---------- 出题列表 ---------- */
function allQ(banks) {
  const out = [];
  (banks || []).forEach(b => (b.questions || []).forEach(q => out.push(q)));
  return out;
}
function banksOfCat(banks, cat) { return (banks || []).filter(b => b.cat === cat); }
function buildList(banks, cfg) {
  let qs;
  if (cfg.bank === '__all') qs = allQ(banks).slice();
  else if (String(cfg.bank).indexOf('cat:') === 0) qs = banksOfCat(banks, String(cfg.bank).slice(4))
    .reduce((a, b) => a.concat(b.questions), []).slice();
  else {
    const b = (banks || []).find(x => x.id === cfg.bank);
    qs = b ? b.questions.slice() : [];
  }
  const t = today();
  if (cfg.mode === 'wrong') qs = qs.filter(q => q.wrong && q.wrong.nextAt <= t);
  else if (cfg.mode === 'rev') qs = qs.filter(q => q.rev && q.rev.nextAt <= t);
  else if (cfg.mode === 'new') qs = qs.filter(q => !q.st.seen);
  else if (cfg.mode === 'due') qs = qs.filter(q => (q.wrong && q.wrong.nextAt <= t) || (q.rev && q.rev.nextAt <= t));
  if (cfg.type) qs = qs.filter(q => q.type === cfg.type);
  if (cfg.tag) qs = qs.filter(q => (q.tags || []).indexOf(cfg.tag) >= 0);
  if (cfg.limit) qs = qs.slice(0, cfg.limit);
  // 乱序
  for (let i = qs.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t2 = qs[i]; qs[i] = qs[j]; qs[j] = t2; }
  return qs;
}
function dueQs(banks, t) { t = t || today(); return allQ(banks).filter(q => q.wrong && q.wrong.nextAt <= t); }
function dueRevQs(banks, t) { t = t || today(); return allQ(banks).filter(q => q.rev && q.rev.nextAt <= t); }

/* ---------- 记录一次作答 ---------- */
function bumpToday(log, ok) {
  const k = today();
  log[k] = log[k] || { n: 0, ok: 0 };
  log[k].n++; if (ok) log[k].ok++;
}
function record(q, ok, log) {
  q.st.seen++; q.st.last = Date.now();
  bumpToday(log || {}, ok);
  if (ok) {
    q.st.ok++;
    if (q.wrong) {
      q.wrong.level = Math.min(q.wrong.level + 1, INTERVALS.length - 1);
      q.wrong.nextAt = dayAdd(today(), INTERVALS[q.wrong.level]);
      if (q.wrong.level >= INTERVALS.length - 1) q.wrong = null;
    }
    if (q.rev) {
      q.rev.level = Math.min(q.rev.level + 1, INTERVALS.length - 1);
      q.rev.nextAt = dayAdd(today(), INTERVALS[q.rev.level]);
      if (q.rev.level >= INTERVALS.length - 1) q.rev = null;
    } else if (!q.wrong) {
      q.rev = { level: 0, nextAt: dayAdd(today(), INTERVALS[0]) };
    }
  } else {
    q.st.no++;
    q.wrong = { level: 0, nextAt: dayAdd(today(), INTERVALS[0]), cnt: (q.wrong ? q.wrong.cnt || 0 : 0) + 1, last: Date.now() };
    q.rev = null;
  }
  return q;
}

/* ---------- 题库文件解析 ----------
   支持三种：备份包 {banks:[...]}、单题库 {questions:[...]}、分章节 {cats:[{cat,questions}]} */
function parseBankFile(name, text) {
  // 微信 / 部分编辑器转存的文件带 UTF-8 BOM，JSON.parse 会直接炸
  text = String(text || '').replace(/^\uFEFF/, '').trim();
  let d;
  try { d = JSON.parse(text); }
  catch (e) { throw new Error('不是合法的 JSON'); }
  const baseName = String(name || '').replace(/\.(json|txt)$/i, '');
  if (Array.isArray(d)) d = { questions: d };
  if (!d || typeof d !== 'object') throw new Error('内容不是题库对象');
  // 备份包
  if (Array.isArray(d.banks) && d.banks.length) {
    return { kind: 'backup', name: baseName, cat: '', banks: d.banks.map(b => ({
      name: String(b.name || baseName), cat: String(b.cat || ''),
      questions: (b.questions || []).map(normQ)
    })) };
  }
  // 分章节
  if (Array.isArray(d.cats) && d.cats.length) {
    return { kind: 'cats', name: baseName, cat: '', banks: d.cats.map(c => ({
      name: String(c.cat || baseName), cat: '', _cat: String(c.cat || ''),
      questions: (c.questions || []).map(normQ)
    })) };
  }
  // 单题库
  const qs = Array.isArray(d.questions) ? d.questions.map(normQ) : [];
  if (!qs.length) throw new Error('没解析出题目');
  return { kind: 'flat', name: String(d.name || baseName), cat: String(d.cat || ''), banks: [{ name: String(d.name || baseName), cat: String(d.cat || ''), questions: qs }] };
}
// 按题干去重
function dedupByStem(add, existing) {
  const seen = {};
  (existing || []).forEach(q => { seen[stemKey(q.stem).slice(0, 60)] = 1; });
  const keep = [], skip = [];
  add.forEach(q => {
    const k = stemKey(q.stem).slice(0, 60);
    if (!k || seen[k]) { skip.push(q); return; }
    seen[k] = 1; keep.push(q);
  });
  return { add: keep, skip: skip };
}

module.exports = {
  INTERVALS, TYPES, DEFAULT_CAT, uid, today, dayAdd, fmtDay, stemKey,
  normQ, gradeChoice, gradeBlank, grade, fmtAnswer, splitAlts,
  allQ, banksOfCat, buildList, dueQs, dueRevQs, bumpToday, record,
  parseBankFile, dedupByStem
};
