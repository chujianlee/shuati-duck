/* 数据层：本地存档读写 + 导入合并。结构与网页版一致（key 同名），JSON 两端互导。 */
const C = require('./core.js');

const KEY = 'shuati_duck_v1';

function emptyState() {
  return {
    banks: [], activeBank: '', log: {}, theme: 'light',
    sources: [], examName: '', examDate: '',
    touchTipSeen: false, apiSetupSeen: true, autoBakTipSeen: true   // 小程序端不需要这些引导
  };
}
function load() {
  let raw = null;
  try { raw = wx.getStorageSync(KEY); } catch (e) { raw = null; }
  let s = null;
  if (typeof raw === 'string' && raw) { try { s = JSON.parse(raw); } catch (e) { s = null; } }
  else if (raw && typeof raw === 'object') s = raw;
  const st = Object.assign(emptyState(), s || {});
  st.banks = Array.isArray(st.banks) ? st.banks.map(b => ({
    id: b.id || C.uid(), name: String(b.name || '未命名题库'),
    cat: String(b.cat || ''), created: b.created || Date.now(),
    questions: Array.isArray(b.questions) ? b.questions.map(C.normQ) : []
  })) : [];
  st.log = st.log && typeof st.log === 'object' ? st.log : {};
  if (!st.activeBank && st.banks.length) st.activeBank = st.banks[0].id;
  return st;
}
function save(s) {
  try {
    wx.setStorageSync(KEY, JSON.stringify(s));
    return { ok: true };
  } catch (e) {
    return { ok: false, msg: (e && e.errMsg) || '存储写入失败' };
  }
}
function clearAll() {
  try { wx.removeStorageSync(KEY); } catch (e) {}
  return emptyState();
}
function storageInfo() {
  try {
    const i = wx.getStorageInfoSync();
    return { used: i.currentSize || 0, limit: i.limitSize || 10240 };   // 单位 KB
  } catch (e) { return { used: 0, limit: 10240 }; }
}

function makeBank(name, qs, cat) {
  return { id: C.uid(), name: name, cat: cat || '', created: Date.now(), questions: qs || [] };
}
function findBank(s, id) { return s.banks.find(b => b.id === id) || null; }
// 同课程同名章节库复用（导入时合并，不重复建库）
function ensureBank(s, name, cat) {
  let b = s.banks.find(x => x.name === name && x.cat === cat);
  if (!b) { b = makeBank(name, [], cat); s.banks.push(b); }
  return b;
}
/* 导入一个解析好的 pack（来自 parseBankFile）。
   course：课程名（一级分类）。章节类 pack 用它当 cat；为空则每个章节各自成分类。 */
function importPack(s, pack, course) {
  let added = 0, skipped = 0;
  const names = [];
  pack.banks.forEach(bk => {
    const cat = String(course || bk.cat || '').trim();
    const bank = ensureBank(s, bk.name, cat || C.DEFAULT_CAT);
    const r = C.dedupByStem(bk.questions, C.allQ(s.banks));
    skipped += r.skip.length;
    if (!r.add.length) return;
    bank.questions.push.apply(bank.questions, r.add);
    added += r.add.length;
    if (names.indexOf(bk.name) < 0) names.push(bk.name);
  });
  return { added: added, skipped: skipped, names: names };
}
// 删掉 0 题的空壳库
function dropEmpty(s) {
  const before = s.banks.length;
  s.banks = s.banks.filter(b => (b.questions || []).length > 0);
  return before - s.banks.length;
}

/* ---------- 统计 ---------- */
function bankStats(b) {
  const qs = b.questions || [];
  let seen = 0, ok = 0;
  qs.forEach(q => { seen += q.st.seen || 0; ok += q.st.ok || 0; });
  return { n: qs.length, seen: seen, ok: ok, acc: seen ? Math.round(ok / seen * 100) : 0 };
}
function overview(s) {
  const qs = C.allQ(s.banks);
  let seen = 0, ok = 0;
  qs.forEach(q => { seen += q.st.seen || 0; ok += q.st.ok || 0; });
  const t = C.today();
  const tl = s.log[t] || { n: 0, ok: 0 };
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const d = C.dayAdd(t, -i);
    const l = s.log[d] || { n: 0, ok: 0 };
    days.push({ day: d, n: l.n, ok: l.ok });
  }
  return {
    banks: s.banks.length, total: qs.length, seen: seen, ok: ok,
    acc: seen ? Math.round(ok / seen * 100) : 0,
    todayN: tl.n, todayOk: tl.ok,
    dueWrong: C.dueQs(s.banks, t).length, dueRev: C.dueRevQs(s.banks, t).length,
    days: days
  };
}
// 分类（课程）分组：Map 用不了小程序 setData，返回数组
function catGroups(s) {
  const map = {};
  s.banks.forEach(b => {
    const k = b.cat || C.DEFAULT_CAT;
    (map[k] = map[k] || []).push(b);
  });
  return Object.keys(map).map(k => ({
    cat: k, banks: map[k],
    n: map[k].reduce((a, b) => a + (b.questions || []).length, 0)
  }));
}

module.exports = {
  KEY, emptyState, load, save, clearAll, storageInfo,
  makeBank, findBank, ensureBank, importPack, dropEmpty,
  bankStats, overview, catGroups
};
