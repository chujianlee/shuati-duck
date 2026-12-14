/* 打包「分享版」：只挑必要文件，做成一个能直接发给别人的干净文件夹。
   为什么单独一步而不是让人手动拷：
     ① 桌面版里有开发用的东西（比如以后可能加的调试文件），不能一股脑发出去；
     ② 必须保证「刷题鸭.html」是最新的（它由 tools/build-desktop.js 生成）；
     ③ 顺手把版本号写进文件夹名和说明里，收件人才知道自己拿的是哪版。

   用法：
     node tools/build-share.js                     # 打包到 分享包/刷题鸭_分享版_v<版本>/
     node tools/build-share.js 题库A.json 题库B.json  # 额外塞题库进「题库」子文件夹
*/
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, '桌面版');
const OUTROOT = path.join(ROOT, '分享包');

// 只发这些（白名单，比黑名单安全：以后加了调试文件也不会被误发出去）
const MUST = [
  '刷题鸭.html',
  '刷题鸭.ico',
  'app.ps1',
  '安装到桌面.bat',
  '直接打开.bat',
  '卸载快捷方式.bat',
  '先看这个（三步上手）.txt',
  '新手必读（使用SOP）.html',
  '使用说明.txt',
];

const missing = MUST.filter(f => !fs.existsSync(path.join(SRC, f)));
if (missing.length) {
  console.error('缺少文件（先跑 node tools/build-desktop.js）：\n  ' + missing.join('\n  '));
  process.exit(1);
}

const html = fs.readFileSync(path.join(SRC, '刷题鸭.html'), 'utf8');
const ver = (html.match(/const APP_VER = '([\d.]+)'/) || [])[1] || '0';
const OUT = path.join(OUTROOT, '刷题鸭_分享版_v' + ver);
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

let total = 0;
for (const f of MUST) {
  const from = path.join(SRC, f), to = path.join(OUT, f);
  fs.copyFileSync(from, to);
  const kb = fs.statSync(to).size / 1024;
  total += kb;
  console.log('  + ' + f + '  ' + Math.round(kb) + ' KB');
}

/* SOP 里写着版本号（「版本 v18.11」这种），每次出包按当前版本刷一遍：
   否则发出去的说明书自己说的是旧版本，用户会以为没更新。 */
const sopPath = path.join(OUT, '新手必读（使用SOP）.html');
if (fs.existsSync(sopPath)) {
  const before = fs.readFileSync(sopPath, 'utf8');
  const after = before.replace(/v\d+\.\d+/g, 'v' + ver);
  if (after !== before) { fs.writeFileSync(sopPath, after); console.log('  ~ SOP 里的版本号已刷成 v' + ver); }
}

// 额外的题库文件（可选）：放进「题库」子文件夹
const extras = process.argv.slice(2);
if (extras.length) {
  const dir = path.join(OUT, '题库');
  fs.mkdirSync(dir, { recursive: true });
  for (const e of extras) {
    if (!fs.existsSync(e)) { console.log('  ! 跳过（不存在）' + e); continue; }
    fs.copyFileSync(e, path.join(dir, path.basename(e)));
    console.log('  + 题库/' + path.basename(e));
  }
}

// 安全检查：分享包里绝对不能出现密钥
const leak = /sk-[A-Za-z0-9_-]{12,}/.test(html);
console.log('\n版本 v' + ver + ' · 共 ' + Math.round(total) + ' KB · 密钥泄漏检查：' + (leak ? '❌ 发现疑似 Key，别发！' : '✅ 干净'));
console.log('输出：' + OUT);
if (leak) process.exit(2);
