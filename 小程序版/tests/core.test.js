/* 小程序版 core.js 单测（node 直跑，不需要开发者工具） */
const C = require('../utils/core.js');
const Store = require('../utils/store.js');   // store.js 内部用 wx.*，但纯函数部分可测
const fs = require('fs');
const path = require('path');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  -> ' + extra : '')); }
}
function group(t, fn) { console.log('\n' + t); fn(); }

group('日期与间隔（本地日历，不能跨时区错位）', () => {
  ok('today 格式 YYYY-MM-DD', /^\d{4}-\d{2}-\d{2}$/.test(C.today()));
  ok('dayAdd 跨月正确', C.dayAdd('2026-01-31', 1) === '2026-02-01', C.dayAdd('2026-01-31', 1));
  ok('dayAdd 跨年正确', C.dayAdd('2026-12-31', 1) === '2027-01-01', C.dayAdd('2026-12-31', 1));
  ok('dayAdd 闰年正确', C.dayAdd('2028-02-28', 1) === '2028-02-29', C.dayAdd('2028-02-28', 1));
  ok('dayAdd 负天数', C.dayAdd('2026-10-19', -13) === '2026-10-06', C.dayAdd('2026-10-19', -13));
});

group('判分', () => {
  const single = C.normQ({ type: 'single', stem: '1+1', options: ['1', '2'], answer: 'B' });
  ok('单选答对', C.grade(single, 'B').ok === true);
  ok('单选答错', C.grade(single, 'A').ok === false);
  ok('答案为空一律判错', C.grade(C.normQ({ type: 'single', stem: 'x', options: ['a'] }), 'A').ok === false);
  const multi = C.normQ({ type: 'multiple', stem: '哪些', options: ['a', 'b', 'c'], answer: ['A', 'C'] });
  ok('多选全对', C.grade(multi, ['A', 'C']).ok === true);
  ok('多选顺序无关', C.grade(multi, ['C', 'A']).ok === true);
  ok('多选漏选算错', C.grade(multi, ['A']).ok === false);
  const judge = C.normQ({ type: 'judge', stem: '对吗', answer: 'T' });
  ok('判断题 T 对', C.grade(judge, 'T').ok === true);
  ok('判断题 F 错', C.grade(judge, 'F').ok === false);
  ok('判断题补默认选项', judge.options.length === 2 && judge.options[0] === '正确');
  const blank = C.normQ({ type: 'blank', stem: '______ 是图像基本单位', answer: ['像素'] });
  ok('填空答对', C.grade(blank, ['像素']).ok === true);
  ok('填空答错', C.grade(blank, ['分辨率']).ok === false);
  ok('填空忽略大小写空格', C.grade(blank, [' 像素 ']).ok === true);
  ok('填空多写法 / 分隔', C.grade(C.normQ({ type: 'blank', stem: 'x', answer: ['灰度/灰阶'] }), ['灰阶']).ok === true);
  ok('填空不会把 1/2 拆开', C.splitAlts('1/2').length === 1);
  ok('「不共享」不能蒙对「共享」', C.grade(C.normQ({ type: 'blank', stem: 'x', answer: ['共享'] }), ['不共享']).ok === false);
});

group('遗忘曲线 record', () => {
  const log = {};
  const q = C.normQ({ type: 'single', stem: 'q', options: ['a'], answer: 'A' });
  const d0 = C.today();
  C.record(q, false, log);
  ok('答错进错题本', !!q.wrong && q.wrong.level === 0);
  ok('答错 1 天后复习（不是今天）', q.wrong.nextAt === C.dayAdd(d0, 1), q.wrong.nextAt);
  ok('答错清掉复习进度', q.rev === null);
  ok('日志记录一次', log[d0].n === 1 && log[d0].ok === 0);
  for (let i = 0; i < 5; i++) C.record(q, true, log);
  ok('连对 6 轮毕业（错题清空）', q.wrong === null);
  const q2 = C.normQ({ type: 'single', stem: 'q2', options: ['a'], answer: 'A' });
  C.record(q2, true, log);
  ok('首次答对排明天复习', !!q2.rev && q2.rev.nextAt === C.dayAdd(d0, 1));
  ok('间隔序列 1/2/4/7/15/30', C.INTERVALS.join(',') === '1,2,4,7,15,30');
});

group('题库文件解析', () => {
  const p1 = C.parseBankFile('a.json', JSON.stringify({ questions: [{ type: 'single', stem: 's', options: ['x'], answer: 'A' }] }));
  ok('单题库格式', p1.kind === 'flat' && p1.banks[0].questions.length === 1);
  const p2 = C.parseBankFile('b.json', JSON.stringify({ cats: [{ cat: '第1章 绪论', questions: [{ type: 'judge', stem: 's', answer: 'T' }] }] }));
  ok('分章节格式', p2.kind === 'cats' && p2.banks[0].name === '第1章 绪论');
  const p3 = C.parseBankFile('c.json', JSON.stringify({ banks: [{ name: '英语', questions: [{ type: 'blank', stem: 's', answer: ['x'] }] }] }));
  ok('备份包格式', p3.kind === 'backup' && p3.banks[0].name === '英语');
  let threw = false;
  try { C.parseBankFile('d.json', 'not json'); } catch (e) { threw = true; }
  ok('非法 JSON 抛错', threw);
  const dup = C.dedupByStem([p1.banks[0].questions[0]], p1.banks[0].questions);
  ok('同题干去重', dup.add.length === 0 && dup.skip.length === 1);
});

group('用真实 DIP 312 题跑一遍（小程序端导入路径）', () => {
  const dir = path.join(__dirname, '..', '..', '.workbuddy', 'tmp', 'dip-bank');
  if (!fs.existsSync(dir)) { console.log('  (跳过：题库目录不存在)'); return; }
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.json'));
  const s = Store.emptyState();
  let added = 0;
  files.forEach(f => {
    const pack = C.parseBankFile(f, fs.readFileSync(path.join(dir, f), 'utf8'));
    const r = Store.importPack(s, pack, '数字图像处理');
    added += r.added;
  });
  ok('11 个章节全部导入', s.banks.length === 11, s.banks.length);
  ok('共 312 题', added === 312, added);
  ok('分类统一为「数字图像处理」', [...new Set(s.banks.map(b => b.cat))].join(',') === '数字图像处理');
  const groups = Store.catGroups(s);
  ok('只有一个课程分组', groups.length === 1);
  const ov = Store.overview(s);
  ok('统计：题目总数 312', ov.total === 312, ov.total);
  ok('统计：未练时正确率 0', ov.acc === 0);
  // 刷 10 题看看统计和曲线
  const list = C.buildList(s.banks, { bank: '__all', limit: 10 });
  ok('出题 10 道', list.length === 10);
  list.forEach((q, i) => C.record(q, i % 2 === 0, s.log));
  const ov2 = Store.overview(s);
  ok('刷完今日计数', ov2.todayN === 10 && ov2.todayOk === 5, ov2.todayN + '/' + ov2.todayOk);
  ok('答错 5 道进错题本', C.dueQs(s.banks, C.dayAdd(C.today(), 1)).length === 5,
    C.dueQs(s.banks, C.dayAdd(C.today(), 1)).length);
  ok('导出体积可接受（<1MB 单 key 限制）',
    Buffer.byteLength(JSON.stringify({ banks: s.banks, log: s.log }), 'utf8') < 900 * 1024,
    Math.round(Buffer.byteLength(JSON.stringify({ banks: s.banks, log: s.log }), 'utf8') / 1024) + 'KB');
});

console.log('\n' + (fail ? '✗ 失败 ' + fail + ' 项' : '>>> 全部通过（' + pass + ' 项）'));
process.exit(fail ? 1 : 0);
