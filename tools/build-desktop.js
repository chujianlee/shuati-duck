/* 桌面版打包：把主 index.html 复制成「桌面版/刷题鸭.html」，并从 assets/icon.svg
   生成 Windows 快捷方式用的 桌面版/刷题鸭.ico（多尺寸 PNG-in-ICO）。

   为什么要打包而不是直接用根目录 index.html：
     桌面快捷方式需要一个稳定的「程序文件」路径 + 图标，根目录那份随时被开发改动；
     打包后 桌面版/ 就是一个自足的可分发目录，复制到 U 盘也能跑。

   用法： node tools/build-desktop.js
   依赖： C:/Users/HP/.workbuddy/binaries/node/workspace/node_modules/playwright-core */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, '桌面版');
const TMP = path.join(ROOT, '.workbuddy', 'tmp');
const ICO_SIZES = [16, 32, 48, 64, 128, 256];
const { chromium } = require(path.join(
  'C:/Users/HP/.workbuddy/binaries/node/workspace/node_modules/playwright-core'));
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

/** 把若干张 PNG 打包成 ICO（Vista+ 支持 PNG 压缩条目，Win10/11 完全没问题） */
function packIco(pngs) {
  const head = Buffer.alloc(6);
  head.writeUInt16LE(0, 0);          // reserved
  head.writeUInt16LE(1, 2);          // type = icon
  head.writeUInt16LE(pngs.length, 4);
  const dirs = [];
  let offset = 6 + 16 * pngs.length;
  for (const { size, buf } of pngs) {
    const d = Buffer.alloc(16);
    d.writeUInt8(size >= 256 ? 0 : size, 0);   // 0 表示 256
    d.writeUInt8(size >= 256 ? 0 : size, 1);
    d.writeUInt8(0, 2);                        // colorCount
    d.writeUInt8(0, 3);                        // reserved
    d.writeUInt16LE(1, 4);                     // planes
    d.writeUInt16LE(32, 6);                    // bitCount
    d.writeUInt32LE(buf.length, 8);
    d.writeUInt32LE(offset, 12);
    offset += buf.length;
    dirs.push(d);
  }
  return Buffer.concat([head, ...dirs, ...pngs.map(p => p.buf)]);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(TMP, { recursive: true });

  // ① 复制主程序
  const src = path.join(ROOT, 'index.html');
  const dst = path.join(OUT, '刷题鸭.html');
  const html = fs.readFileSync(src, 'utf8');
  fs.writeFileSync(dst, html);
  const ver = (html.match(/const APP_VER = '([\d.]+)'/) || [])[1] || '?';
  console.log('  ✅ 桌面版/刷题鸭.html  (v' + ver + ', ' + Math.round(html.length / 1024) + ' KB)');

  // ② 渲染图标 → 打包 ico
  const svg = fs.readFileSync(path.join(ROOT, 'assets', 'icon.svg'), 'utf8');
  const browser = await chromium.launch({ executablePath: CHROME });
  const pngs = [];
  for (const size of ICO_SIZES) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await page.setContent(
      '<style>html,body{margin:0;padding:0;width:' + size + 'px;height:' + size + 'px;overflow:hidden;background:transparent}' +
      'svg{display:block;width:' + size + 'px;height:' + size + 'px}</style>' + svg,
      { waitUntil: 'load' });
    await page.waitForTimeout(100);
    const f = path.join(TMP, 'ico-' + size + '.png');
    await page.screenshot({ path: f, omitBackground: true });
    await page.close();
    pngs.push({ size, buf: fs.readFileSync(f) });
  }
  await browser.close();
  const ico = packIco(pngs);
  fs.writeFileSync(path.join(OUT, '刷题鸭.ico'), ico);
  console.log('  ✅ 桌面版/刷题鸭.ico  (' + ICO_SIZES.join('/') + ', ' + Math.round(ico.length / 1024) + ' KB)');
  console.log('打包完成 → ' + OUT);
})().catch(e => { console.error('打包失败:', e.message); process.exit(1); });
