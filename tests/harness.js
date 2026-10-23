/**
 * 测试脚手架：把 index.html 里的内联脚本加载进 vm，配合手写 DOM stub 运行，
 * 无需浏览器即可验证刷题鸭的核心逻辑。
 *
 * 用法（在测试文件里）：
 *   const { boot, ok, report } = require('./harness');
 *   const R = boot({ localKey: 'sk-test', fetchImpl: myFetch, storage: {...} });
 *   ok('描述', R('gradeChoice')(q, 'A') === true);
 *   report();   // 打印统计并按失败数设置退出码
 */
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const HTML_PATH = path.join(ROOT, 'index.html');
const LS_KEY = 'shuati_duck_v1';

/* ---------- 极简 DOM stub ---------- */
function mkEl(sel, tag) {
  const cls = new Set();
  const el = {
    _sel: sel,
    nodeType: 1,
    tagName: String(tag || 'DIV').toUpperCase(),
    isContentEditable: false,
    parentElement: null,
    innerHTML: '', textContent: '', value: '', checked: true,
    files: [], style: {}, dataset: {}, disabled: false,
    /* 真 <select> 都有 options 集合；renderBankSel/renderPasteBank 二次渲染时
       会 Array.from(sel.options) 续选，不给这个属性桩会直接炸 */
    options: [],
    classList: {
      add(...c) { c.forEach(x => cls.add(x)); },
      remove(...c) { c.forEach(x => cls.delete(x)); },
      toggle(c, f) {
        const on = (f === undefined) ? !cls.has(c) : !!f;
        if (on) cls.add(c); else cls.delete(c);
        return on;
      },
      contains(c) { return cls.has(c); }
    },
    appendChild(c) { if (c) c.parentElement = el; },
    remove() {}, focus() {}, click() {},
    addEventListener() {},
    /* 按 selector 缓存：弹窗里 $('[data-ok]', root) 挂上去的 onclick，
       测试必须能拿到同一个对象才能点它（否则每次都是新的空元素）。 */
    querySelector(s) { const c = el._q || (el._q = {}); return c[s] || (c[s] = mkEl(s)); },
    querySelectorAll(s) { const c = el._qa || (el._qa = {}); return c[s] || (c[s] = []); }
  };
  return el;
}

function makeStorage(init) {
  const d = Object.assign({}, init || {});
  return {
    _d: d,
    /* 真 localStorage 的枚举接口：storageUsedBytes 靠它们遍历，
       不补的话测试里用量恒为 0，断言会假绿 */
    get length() { return Object.keys(this._d).length; },
    key(i) { const ks = Object.keys(this._d); return i >= 0 && i < ks.length ? ks[i] : null; },
    getItem(k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; },
    setItem(k, v) { this._d[k] = String(v); },
    removeItem(k) { delete this._d[k]; }
  };
}

/**
 * 启动一个干净的应用实例
 * @param {object} o
 *   - localKey: 模拟 apikey.local.js 提供的 window.AI_KEY_LOCAL
 *   - fetchImpl: 注入的 fetch（默认直接抛错，避免误发真实请求）
 *   - storage: 预置的 localStorage 数据
 *   - extraGlobals: 额外注入 sandbox 的全局（如 { showSaveFilePicker, indexedDB }）
 * @returns {Function} R(expr) —— 在应用作用域内求值
 */
function boot(o) {
  o = o || {};
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  // 取「最长的那段内联脚本」：不要依赖位置。
  // （apikey.local.js 的 <script src> 曾经固定在主脚本前面，现在挪到页面末尾
  //   不挡首屏了；靠位置取会把末尾那段几行的补写脚本当成主脚本。）
  const inlines = [];
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(html))) inlines.push(m[1]);
  const code = inlines.sort((a, b) => b.length - a.length)[0];
  if (!code) throw new Error('在 index.html 中未找到主脚本');

  const cache = {};
  const listeners = {};
  const created = [];
  const sb = {
    console,
    document: {
      body: { nodeType: 1, tagName: 'BODY', isContentEditable: false, parentElement: null, dataset: {},
              appendChild(c) { (this.children = this.children || []).push(c); } },
      head: { appendChild() {} },
      /* 记录新建的元素，测试可查 download() 实际写进去的文件名 */
      createElement: () => { const e = mkEl('created'); created.push(e); return e; },
      _elements: created,
      /* 记录监听器，测试可用 document._fire(type, evt) 触发，做事件级集成断言 */
      addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
      _listeners: listeners,
      _fire(t, evt) { (listeners[t] || []).forEach(fn => fn(evt)); },
      querySelector(s) { return cache[s] || (cache[s] = mkEl(s)); },
      querySelectorAll(s) { const k = 'a' + s; return cache[k] || (cache[k] = []); },
      getElementById(id) { return cache['#' + id] || (cache['#' + id] = mkEl('#' + id)); }
    },
    localStorage: o.noStorage
      ? { setItem() { throw new Error('denied'); }, getItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } }
      : makeStorage(o.storage),
    /* 手机端入口卡片要读 location（区分 file:// / 网页版）——默认装成双击打开 */
    location: { protocol: 'file:', href: 'file:///C:/index.html' },
    navigator: { clipboard: { writeText: async () => {} },
                 userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', maxTouchPoints: 0 },
    fetch: o.fetchImpl || (() => { throw new TypeError('测试环境禁止真实网络请求'); }),
    /* 真 URL 构造器（entryUrl 等要解析地址）；createObjectURL 仍是桩 */
    URL: Object.assign(globalThis.URL, { createObjectURL: () => 'blob:mock', revokeObjectURL() {} }),
    Blob: function () {},
    /* 不真的排程：避免答题延时提交在测试进程里异步乱跑 */
    setTimeout: () => 0,
    clearTimeout: () => {},
    /* 模考计时器：测试里也不能真跑，返回 0 当句柄即可 */
    setInterval: () => 0,
    clearInterval: () => {},
    /* go() 会滚回顶部，沙箱里静默即可 */
    scrollTo() {},
    /* window 级事件（pagehide 等）转嫁到 document 的监听记录上 */
    addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
    Date, Math, JSON, RegExp, String, Number, Array, Object, Error, Promise
  };
  sb.window = sb;
  if (o.localKey) sb.AI_KEY_LOCAL = o.localKey;
  // 额外全局（自动备份测试要桩 showSaveFilePicker / indexedDB）
  if (o.extraGlobals) Object.keys(o.extraGlobals).forEach(k => { sb[k] = o.extraGlobals[k]; });

  const ctx = vm.createContext(sb);
  vm.runInContext(code, ctx);
  return expr => vm.runInContext(expr, ctx);
}

/* ---------- 微型断言框架 ---------- */
const state = { pass: 0, fail: 0, group: '' };
function group(name) { state.group = name; console.log('\n── ' + name + ' ──'); }
function ok(name, cond, extra) {
  if (cond) { state.pass++; console.log('  PASS  ' + name); }
  else { state.fail++; console.log('  FAIL  ' + name + (extra !== undefined ? '  →  ' + extra : '')); }
}
function eq(name, actual, expect) {
  const a = JSON.stringify(actual), e = JSON.stringify(expect);
  ok(name, a === e, '实际 ' + a + '，期望 ' + e);
}
function report() {
  console.log('\n' + '='.repeat(46));
  console.log(state.fail ? '>>> ' + state.fail + ' 项失败 / 共 ' + (state.pass + state.fail) + ' 项'
                         : '>>> 全部通过（' + state.pass + ' 项）');
  console.log('='.repeat(46));
  process.exit(state.fail ? 1 : 0);
}

module.exports = { boot, group, ok, eq, report, LS_KEY, ROOT };
