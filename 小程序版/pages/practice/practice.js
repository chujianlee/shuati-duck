const C = require('../../utils/core.js');
const Store = require('../../utils/store.js');
const app = getApp();
const PROG_KEY = 'shuati_duck_practice';

const MODES = [
  { label: '全部题', value: '' },
  { label: '只做新题', value: 'new' },
  { label: '今日错题', value: 'wrong' },
  { label: '今日复习', value: 'rev' },
  { label: '到期错题+复习', value: 'due' }
];
const LIMITS = [
  { label: '不限', value: 0 },
  { label: '20 题', value: 20 },
  { label: '50 题', value: 50 }
];

Page({
  data: {
    stage: 'setup',            // setup | doing | done
    scopes: [], scopeIdx: 0,
    modes: MODES.map(m => m.label), modeIdx: 0,
    limits: LIMITS.map(l => l.label), limitIdx: 0,
    resume: null,
    // 答题中
    total: 0, idx: 0, cur: null, opts: [], blankCount: 0, inputs: [],
    picked: null, answered: false, okNow: false, resultText: '', expShown: false,
    okN: 0, noN: 0,
    // 结束
    accText: '', hasQ: false
  },

  onShow() {
    const s = app.state;
    if (!s) app.reload();
    const scopes = this.buildScopes(app.state);
    let scopeIdx = this.data.scopeIdx;
    // 从题库页点某个章节/分类过来：自动选中那个范围
    if (app.pendingScope) {
      const i = scopes.findIndex(x => x.value === app.pendingScope.value);
      if (i >= 0) scopeIdx = i;
      app.pendingScope = null;
    }
    if (scopeIdx >= scopes.length) scopeIdx = 0;
    let resume = null;
    try {
      const p = wx.getStorageSync(PROG_KEY);
      if (p && p.ids && p.idx < p.ids.length) resume = p;
    } catch (e) {}
    this.setData({
      scopes: scopes, scopeIdx: scopeIdx, resume: resume,
      hasQ: C.allQ(app.state.banks).length > 0
    });
  },

  buildScopes(s) {
    const out = [{ label: '全部题库（' + C.allQ(s.banks).length + ' 题）', value: '__all' }];
    const groups = Store.catGroups(s);
    groups.forEach(g => {
      if (g.banks.length > 1 || (g.banks.length === 1 && g.banks[0].name !== g.cat)) {
        out.push({ label: '📁 ' + g.cat + '（整类 ' + g.n + ' 题）', value: 'cat:' + g.cat });
      }
    });
    s.banks.forEach(b => out.push({ label: b.name + '（' + b.questions.length + '）', value: b.id }));
    return out;
  },

  onScope(e) { this.setData({ scopeIdx: +e.detail.value }); },
  onMode(e) { this.setData({ modeIdx: +e.detail.value }); },
  onLimit(e) { this.setData({ limitIdx: +e.detail.value }); },

  start() {
    const s = app.state;
    const scope = this.data.scopes[this.data.scopeIdx];
    const mode = MODES[this.data.modeIdx].value;
    const limit = LIMITS[this.data.limitIdx].value;
    const list = C.buildList(s.banks, { bank: scope.value, mode: mode, limit: limit });
    if (!list.length) {
      wx.showToast({ title: '这个范围内没有题', icon: 'none' });
      return;
    }
    try { wx.removeStorageSync(PROG_KEY); } catch (e) {}
    this.setData({ resume: null });
    this.begin(list, { bank: scope.value, mode: mode, limit: limit });
  },

  resumeGo() {
    const p = this.data.resume;
    const map = {};
    C.allQ(app.state.banks).forEach(q => { map[q.id] = q; });
    const list = p.ids.map(id => map[id]).filter(Boolean);
    if (!list.length) { wx.showToast({ title: '上次的题已不在题库里', icon: 'none' }); return; }
    this.begin(list, p.cfg, p.idx, p.okN || 0, p.noN || 0);
  },
  resumeDrop() {
    try { wx.removeStorageSync(PROG_KEY); } catch (e) {}
    this.setData({ resume: null });
  },

  begin(list, cfg, from, okN, noN) {
    this.list = list;
    this.cfg = cfg;
    this.setData({
      stage: 'doing', total: list.length, idx: from || 0,
      okN: okN || 0, noN: noN || 0
    });
    this.render();
  },

  render() {
    const q = this.list[this.data.idx];
    if (!q) { this.finish(); return; }
    const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
    const opts = (q.options || []).map((o, i) => ({ k: letters[i], text: o }));
    const blankCount = Math.max((String(q.stem).match(/______/g) || []).length,
      Array.isArray(q.answer) ? q.answer.length : 1);
    this.setData({
      cur: q, opts: opts, blankCount: blankCount,
      inputs: new Array(blankCount).fill(''),
      picked: q.type === 'multiple' ? [] : null,
      answered: false, okNow: false, resultText: '', expShown: false
    });
    this.saveProgress();
  },

  saveProgress() {
    try {
      wx.setStorageSync(PROG_KEY, {
        ids: this.list.map(q => q.id), idx: this.data.idx,
        cfg: this.cfg, okN: this.data.okN, noN: this.data.noN, at: Date.now()
      });
    } catch (e) {}
  },

  pick(e) {
    if (this.data.answered) return;
    const k = e.currentTarget.dataset.k;
    const q = this.data.cur;
    if (q.type === 'multiple') {
      const arr = (this.data.picked || []).slice();
      const i = arr.indexOf(k);
      if (i >= 0) arr.splice(i, 1); else arr.push(k);
      this.setData({ picked: arr });
    } else {
      this.setData({ picked: k });
    }
  },
  onInput(e) {
    const i = +e.currentTarget.dataset.i;
    const inputs = this.data.inputs.slice();
    inputs[i] = e.detail.value;
    this.setData({ inputs: inputs });
  },

  submit() {
    if (this.data.answered) return;
    const q = this.data.cur;
    let picked = this.data.picked;
    if (q.type === 'blank') picked = this.data.inputs;
    if (q.type === 'essay') { this.setData({ expShown: true }); return; }
    if (q.type === 'multiple' && (!picked || !picked.length)) { wx.showToast({ title: '至少选一个', icon: 'none' }); return; }
    if (!picked && q.type !== 'blank') { wx.showToast({ title: '先选个答案', icon: 'none' }); return; }
    const r = C.grade(q, picked);
    C.record(q, r.ok, app.state.log);
    app.save();
    const okN = this.data.okN + (r.ok ? 1 : 0);
    const noN = this.data.noN + (r.ok ? 0 : 1);
    this.setData({
      answered: true, okNow: r.ok, expShown: true, okN: okN, noN: noN,
      resultText: r.ok ? '✅ 答对了' : '❌ 答错　正确答案：' + C.fmtAnswer(q) +
        (r.detail ? '（' + r.detail + '）' : '')
    });
    this.saveProgress();
  },

  // 简答题自评
  selfOk() { this.finishOne(true); },
  selfNo() { this.finishOne(false); },
  finishOne(ok) {
    const q = this.data.cur;
    C.record(q, ok, app.state.log);
    app.save();
    this.setData({
      answered: true, expShown: true, okNow: ok,
      okN: this.data.okN + (ok ? 1 : 0), noN: this.data.noN + (ok ? 0 : 1),
      resultText: ok ? '✅ 已标记掌握' : '❌ 已进错题本'
    });
    this.saveProgress();
  },

  next() {
    if (this.data.idx + 1 >= this.list.length) { this.finish(); return; }
    this.setData({ idx: this.data.idx + 1 });
    this.render();
  },
  finish() {
    const done = this.data.okN + this.data.noN;
    const acc = done ? Math.round(this.data.okN / done * 100) : 0;
    try { wx.removeStorageSync(PROG_KEY); } catch (e) {}
    this.setData({ stage: 'done', accText: done ? (this.data.okN + '/' + done + '　正确率 ' + acc + '%') : '本次没答题' });
  },
  backSetup() {
    this.setData({ stage: 'setup' });
    this.onShow();
  }
});
