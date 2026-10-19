const C = require('../../utils/core.js');
const Store = require('../../utils/store.js');
const Importer = require('../../utils/importer.js');
const app = getApp();

Page({
  data: { groups: [], open: {}, total: 0, bankN: 0 },

  onShow() { this.refresh(); },

  refresh() {
    const s = app.state;
    const groups = Store.catGroups(s).map(g => ({
      cat: g.cat, n: g.n,
      banks: g.banks.map(b => {
        const st = Store.bankStats(b);
        return { id: b.id, name: b.name, n: st.n, acc: st.acc, seen: st.seen };
      })
    }));
    // 只有一个库且同名的组（如「第1章 绪论」分类下就它自己）直接摊平，不再套一层
    const flat = [], tree = [];
    groups.forEach(g => {
      if (g.banks.length === 1 && g.banks[0].name === g.cat) flat.push(g.banks[0]);
      else tree.push(g);
    });
    const open = this.data.open || {};
    tree.forEach(g => { if (open[g.cat] === undefined) open[g.cat] = false; });
    this.setData({
      groups: tree, flat: flat, open: open,
      total: C.allQ(s.banks).length, bankN: s.banks.length
    });
  },

  toggle(e) {
    const k = e.currentTarget.dataset.cat;
    const open = this.data.open;
    open[k] = !open[k];
    this.setData({ open: open });
  },

  // 选中某个题库去刷：记住范围后跳到练习页
  gotoPractice(e) {
    const id = e.currentTarget.dataset.id;
    const b = app.state.banks.find(x => x.id === id);
    if (!b) return;
    app.pendingScope = { value: id, label: b.name };
    wx.switchTab({ url: '/pages/practice/practice' });
  },
  gotoCat(e) {
    const cat = e.currentTarget.dataset.cat;
    app.pendingScope = { value: 'cat:' + cat, label: cat };
    wx.switchTab({ url: '/pages/practice/practice' });
  },

  delBank(e) {
    const id = e.currentTarget.dataset.id;
    const b = app.state.banks.find(x => x.id === id);
    if (!b) return;
    wx.showModal({
      title: '删除题库', content: '确定删除「' + b.name + '」（' + b.questions.length + ' 题）？删了就找不回来了。',
      success: r => {
        if (!r.confirm) return;
        app.state.banks = app.state.banks.filter(x => x.id !== id);
        app.save();
        this.refresh();
        wx.showToast({ title: '已删除' });
      }
    });
  },

  /* ---------- 从微信聊天记录里选 JSON 导入 ---------- */
  chooseImport() {
    Importer.chooseAndImport(app, () => this.refresh());
  }
});
