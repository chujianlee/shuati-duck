const C = require('../../utils/core.js');
const Store = require('../../utils/store.js');
const app = getApp();

Page({
  data: { ov: null, banks: [], days: [], maxN: 1 },

  onShow() {
    const s = app.state;
    const ov = Store.overview(s);
    const days = ov.days.map(d => ({ day: d.day.slice(5), n: d.n, ok: d.ok }));
    const maxN = Math.max(1, ...days.map(d => d.n));
    const banks = s.banks.map(b => {
      const st = Store.bankStats(b);
      return { name: b.name, n: st.n, acc: st.acc, seen: st.seen, cat: b.cat };
    }).sort((a, b) => b.n - a.n);
    this.setData({ ov: ov, days: days, maxN: maxN, banks: banks });
  }
});
