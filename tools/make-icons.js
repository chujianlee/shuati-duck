/* 生成 PWA 图标：assets/icon.svg → .publish/icon-{180,192,512}.png
   为什么用浏览器渲染而不是纯代码画：手绘像素抗锯齿差、改形状成本高；
   本机本来就有 Chrome + playwright-core，渲染一次最省心。
   依赖：C:/Users/HP/.workbuddy/binaries/node/workspace/node_modules/playwright-core
   用法： node tools/make-icons.js   （改了 assets/icon.svg 后重跑一次即可） */
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, '.publish');
const SIZES = [180, 192, 512];
const { chromium } = require(path.join(
  'C:/Users/HP/.workbuddy/binaries/node/workspace/node_modules/playwright-core'));
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

(async () => {
  const svg = fs.readFileSync(path.join(ROOT, 'assets', 'icon.svg'), 'utf8');
  const browser = await chromium.launch({ executablePath: CHROME });
  for (const s of SIZES) {
    const page = await browser.newPage({
      viewport: { width: s, height: s }, deviceScaleFactor: 1
    });
    await page.setContent(
      '<style>html,body{margin:0;padding:0;width:' + s + 'px;height:' + s + 'px;overflow:hidden}' +
      'svg{display:block;width:' + s + 'px;height:' + s + 'px}</style>' + svg,
      { waitUntil: 'load' });
    await page.waitForTimeout(120);
    await page.screenshot({ path: path.join(OUT, 'icon-' + s + '.png'), omitBackground: true });
    await page.close();
    console.log('  ✅ .publish/icon-' + s + '.png');
  }
  await browser.close();
  console.log('图标生成完毕（' + SIZES.join(' / ') + '）');
})().catch(e => { console.error('失败:', e.message); process.exit(1); });
