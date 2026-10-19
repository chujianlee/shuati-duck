/* 小程序入口：只负责把存档读进全局，页面各自读写 getApp().state */
const Store = require('./utils/store.js');

App({
  state: null,
  onLaunch() {
    this.state = Store.load();
  },
  save() {
    const r = Store.save(this.state);
    if (!r.ok) {
      wx.showToast({ title: '存档写入失败', icon: 'none' });
      console.error('save failed', r.msg);
    }
    return r.ok;
  },
  reload() { this.state = Store.load(); }
});
