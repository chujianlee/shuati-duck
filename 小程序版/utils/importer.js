/* 从微信聊天记录里选 JSON 导入题库（题库页 / 我的页共用）
   这是小程序版最香的一点：手机上不用下载文件、不用文件 App，
   微信里收到什么题，点开就能直接选进来。 */
const C = require('./core.js');
const Store = require('./store.js');

function chooseAndImport(app, onDone) {
  wx.chooseMessageFile({
    count: 20, type: 'file', extension: ['json', 'txt'],
    success(res) {
      const files = res.tempFiles || [];
      if (!files.length) return;
      wx.showLoading({ title: '解析中…' });
      const packs = [];
      const fs = wx.getFileSystemManager();
      files.forEach(f => {
        try {
          const txt = fs.readFileSync(f.path, 'utf8');
          packs.push(C.parseBankFile(f.name, txt));
        } catch (err) { console.error('解析失败', f.name, err); }
      });
      wx.hideLoading();
      if (!packs.length) { wx.showToast({ title: '没解析出题目', icon: 'none' }); return; }
      // 分章节的题库（cats）需要课程名当一级分类，否则每个章节各自成一摊
      const needCourse = packs.some(p => p.kind === 'cats');
      if (!needCourse) return run(packs, '');
      wx.showModal({
        title: '这门课叫什么？', content: '', editable: true,
        placeholderText: '如：数字图像处理', confirmText: '确定',
        success: r => {
          if (r.confirm) run(packs, String(r.content || '').trim());
        }
      });

      function run(packs2, course) {
        let added = 0, skipped = 0;
        packs2.forEach(p => {
          const r = Store.importPack(app.state, p, course);
          added += r.added; skipped += r.skipped;
        });
        Store.dropEmpty(app.state);
        app.save();
        wx.showModal({
          title: '导入完成',
          content: '新增 ' + added + ' 题' + (skipped ? '，跳过重复 ' + skipped + ' 题' : '') +
            (course ? '　课程：' + course : ''),
          showCancel: false
        });
        if (onDone) onDone({ added: added, skipped: skipped });
      }
    },
    fail(err) { console.log('chooseMessageFile fail', err); }
  });
}

/* 导出：把存档写成文件，直接转发给微信好友/文件传输助手。
   电脑上微信收到后，拖进网页版刷题鸭就能导入 —— 两端互通闭环。 */
function exportFile(app) {
  const data = {
    banks: app.state.banks, log: app.state.log,
    activeBank: app.state.activeBank, theme: app.state.theme,
    examName: app.state.examName, examDate: app.state.examDate
  };
  const json = JSON.stringify(data);
  const name = 'shuati-duck-' + C.today() + '.json';
  const path = (wx.env && wx.env.USER_DATA_PATH ? wx.env.USER_DATA_PATH : '') + '/' + name;
  try {
    wx.getFileSystemManager().writeFileSync(path, json, 'utf8');
  } catch (e) {
    wx.setClipboardData({ data: json });
    wx.showModal({ title: '已复制到剪贴板', content: '存档较大，直接复制给你了。粘贴到网页版「📋 粘贴备份文本」即可。', showCancel: false });
    return;
  }
  if (wx.shareFileMessage) {
    wx.shareFileMessage({
      filePath: path, fileName: name,
      fail() { fallbackCopy(json); }
    });
  } else fallbackCopy(json);

  function fallbackCopy(txt) {
    wx.setClipboardData({ data: txt });
    wx.showModal({ title: '已复制备份', content: '当前版本不支持转发文件，备份已复制到剪贴板，粘贴到网页版即可。', showCancel: false });
  }
}

module.exports = { chooseAndImport, exportFile };
