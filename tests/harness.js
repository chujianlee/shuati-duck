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
function mkEl(sel) {
  const el = {
    _sel: sel,
    innerHTML: '', textContent: '', value: '', checked: true,
    files: [], style: {}, dataset: {}, disabled: false,
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    appendChild() {}, remove() {}, focus() {}, click() {},
    addEventListener() {},
    querySelector(s) { return mkEl(s); },
    querySelectorAll() { return []; }
  };
  return el;
}

function makeStorage(init) {
  const d = Object.assign({}, init || {});
  return {
    _d: d,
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
 * @returns {Function} R(expr) —— 在应用作用域内求值
 */
function boot(o) {
  o = o || {};
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const m = html.match(/<script src="apikey\.local\.js"><\/script>\s*<script>([\s\S]*?)<\/script>/);
  if (!m) throw new Error('在 index.html 中未找到主脚本');
  const code = m[1];

  const cache = {};
  const sb = {
    console,
    document: {
      body: { dataset: {} },
      head: { appendChild() {} },
      createElement: () => mkEl('created'),
      addEventListener() {},
      querySelector(s) { return cache[s] || (cache[s] = mkEl(s)); },
      querySelectorAll(s) { const k = 'a' + s; return cache[k] || (cache[k] = []); }
    },
    localStorage: makeStorage(o.storage),
    navigator: { clipboard: { writeText: async () => {} } },
    fetch: o.fetchImpl || (() => { throw new TypeError('测试环境禁止真实网络请求'); }),
    URL: { createObjectURL: () => 'blob:mock', revokeObjectURL() {} },
    Blob: function () {},
    setTimeout, Date, Math, JSON, RegExp, String, Number, Array, Object, Error, Promise
  };
  sb.window = sb;
  if (o.localKey) sb.AI_KEY_LOCAL = o.localKey;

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
