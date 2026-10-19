const C = require('../../utils/core.js');
const Store = require('../../utils/store.js');
const Importer = require('../../utils/importer.js');
const app = getApp();

Page({
  data: { total: 0, bankN: 0, usedKB: 0, limitKB: 0, pct: 0, today: '' },

  onShow() {
    const info = Store.storageInfo();
    this.setData({
      total: C.allQ(app.state.banks).length,
      bankN: app.state.banks.length,
      usedKB: info.used, limitKB: info.limit,
      pct: Math.min(100, Math.round(info.used / info.limit * 100)),
      today: C.today()
    });
  },

  doImport() { Importer.chooseAndImport(app, () => this.onShow()); },
  doExport() { Importer.exportFile(app); },

  clearAll() {
    wx.showModal({
      title: '清空所有数据', content: '题库、做题记录、统计全部删除，无法恢复。确定？',
      confirmColor: '#e17055',
      success: r => {
        if (!r.confirm) return;
        app.state = Store.clearAll();
        try { wx.removeStorageSync('shuati_duck_practice'); } catch (e) {}
        this.onShow();
        wx.showToast({ title: '已清空' });
      }
    });
  },

  copyTip() {
    wx.setClipboardData({
      data: 'https://shuati-duck.app.workbuddy.host/',
      success: () => wx.showToast({ title: '网址已复制' })
    });
  }
});
