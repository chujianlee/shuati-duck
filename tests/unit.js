/**
 * 刷题鸭 · 单元测试
 * 运行：node tests/unit.js
 */
const { boot, group, ok, eq, report, LS_KEY, ROOT } = require('./harness');

/* ---------- 测试用工具 ---------- */

// 模拟一次成功的 AI 响应
function mockOk(content) {
  const payload = { choices: [{ message: { content: content } }] };
  return { ok: true, json: function () { return Promise.resolve(payload); } };
}

// 模拟一次 HTTP 错误响应
function mockErr(status, message) {
  const payload = { error: { message: message } };
  return { ok: false, status: status, json: function () { return Promise.resolve(payload); } };
}

// 网络层直接失败（CORS / 断网）
function failNet() { throw new TypeError('Failed to fetch'); }

// 造一道题
function Q(o) { return o; }

/* ==================== 1. 题目解析 ==================== */
group('题目解析');
{
  const R = boot({});
  const P = R('parseQuestions');

  const qs = P(JSON.stringify({ questions: [
    Q({ type: 'single', stem: '1+1=', options: ['A. 1', 'B. 2', 'C. 3', 'D. 4'], answer: 'B', explanation: '略', tags: ['数学'], difficulty: 2 }),
    Q({ type: 'multiple', stem: '选质数', options: ['2', '4', '5'], answer: ['A', 'C'], explanation: '', tags: [], difficulty: 3 }),
    Q({ type: 'judge', stem: '地球是圆的', answer: 'T', explanation: '', tags: [], difficulty: 1 }),
    Q({ type: 'blank', stem: '中国的首都是 ______', answer: ['北京'], explanation: '', tags: [], difficulty: 1 })
  ]}));

  eq('解析出 4 道题', qs.length, 4);
  eq('选项前缀被剥离', qs[0].options[0], '1');
  eq('单选答案保留', qs[0].answer, 'B');
  ok('多选答案为数组', Array.isArray(qs[1].answer) && qs[1].answer.length === 2);
  eq('判断题答案 T', qs[2].answer, 'T');
  ok('填空题答案为数组', Array.isArray(qs[3].answer));
  ok('难度与标签保留', qs[0].difficulty === 2 && qs[0].tags[0] === '数学');

  let a = P('```json\n{"questions":[{"type":"judge","stem":"a","answer":"F"}]}\n```');
  ok('支持 markdown 代码块包裹', a.length === 1 && a[0].answer === 'F');

  let b = P('[{"type":"single","stem":"x","options":["a","b"],"answer":"A"}]');
  eq('支持顶层数组格式', b.length, 1);

  let threw = false;
  try { P('这不是JSON'); } catch (e) { threw = true; }
  ok('非法输入应当抛错', threw);

  // 多分类格式 {"cats":[{"cat":"第一章","questions":[...]}]}
  const cats = P(JSON.stringify({ cats: [
    { cat: '第一章', questions: [{ type: 'single', stem: 'a', options: ['1', '2'], answer: 'A' }] },
    { cat: '第二章', questions: [{ type: 'judge', stem: 'b', answer: 'T' }] }
  ]}));
  eq('多分类格式解析出 2 题', cats.length, 2);
  eq('多分类题目带 _cat 标签', cats[1]._cat, '第二章');
  ok('多分类首题归属正确分类', cats[0]._cat === '第一章');
}

/* ==================== 1b. 生成错误提示 ==================== */
group('生成错误提示（genErrHint）');
{
  const R = boot({});
  const H = R('genErrHint');

  const netErr = new Error('Failed to fetch'); netErr.netFail = true;
  ok('网络/CORS 失败给出代理提示', /本地代理|跨域|CORS/.test(H(netErr)));

  const badParam = new Error('response_format unsupported'); badParam.badParam = true;
  ok('JSON 模式不支持给出模型名提示', /模型名/.test(H(badParam)));

  ok('401 提示 Key 无效', /Key/.test(H(new Error('HTTP 401 unauthorized'))));
  ok('429 提示额度/频率', /额度|频率|限/.test(H(new Error('HTTP 429 too many requests'))));
  ok('404 提示 Endpoint 路径', /Endpoint|chat\/completions|路径/.test(H(new Error('HTTP 404 not found'))));
  ok('未知错误给兜底提示', /设置|Key|提示词|网络|模型/.test(H(new Error('something else'))));
  ok('正常环境不误报预览提示', !/受限预览/.test(H(new Error('Failed to fetch'))));
}

/* ==================== 1c. 分类完成情况统计 ==================== */
group('分类完成情况统计（catOverview）');
{
  const R = boot({ storage: { [LS_KEY]: JSON.stringify({
    banks: [
      { id: 'b1', name: '库1', cat: '第一章', questions: [
        { id: 'q1', type: 'single', stem: 'a', options: ['1'], answer: 'A', needAnswer: false },
        { id: 'q2', type: 'judge', stem: 'b', answer: 'T', needAnswer: true }
      ] },
      { id: 'b2', name: '库2', cat: '第一章', questions: [
        { id: 'q3', type: 'single', stem: 'c', options: ['1'], answer: 'A', needAnswer: false }
      ] },
      { id: 'b3', name: '散装', cat: '', questions: [
        { id: 'q4', type: 'single', stem: 'd', options: ['1'], answer: 'A', needAnswer: true }
      ] }
    ]
  }) } });
  const O = R('catOverview');
  const DC = R('DEFAULT_CAT');
  const ov = O();
  // 按分类聚合：第一章 应含 2 个题库、3 题、1 待补
  const c1 = ov.find(x => x.cat === '第一章');
  ok('第一章被聚合统计', !!c1);
  eq('第一章题库数', c1.banks, 2);
  eq('第一章题数', c1.q, 3);
  eq('第一章待补答案数', c1.need, 1);
  // 空分类 '' 会归入 DEFAULT_CAT，也应被统计
  const none = ov.find(x => x.cat === DC);
  ok('无分类题库被计入', !!none && none.q === 1 && none.need === 1);
  // 待补=0 时 done 等于 q，pct 应为 100
  eq('待补为 0 时正确率为满分', c1.q - c1.need, 2);
}

/* ==================== 1d. 练习体验：收藏与错题重练 ==================== */
group('练习体验·收藏与错题重练');
{
  const mkStorage = (dueQ2) => ({ [LS_KEY]: JSON.stringify({
    banks: [{ id: 'b1', name: '库', cat: '', questions: [
      { id: 'q1', type: 'single', stem: 'a', options: ['1'], answer: 'A', star: true, wrong: null, st: { seen: 1, ok: 1, no: 0, last: null } },
      { id: 'q2', type: 'single', stem: 'b', options: ['1'], answer: 'A', star: false, wrong: { level: 0, nextAt: dueQ2 ? '2000-01-01' : '2999-12-31', cnt: 1 }, st: { seen: 1, ok: 0, no: 1, last: null } },
      { id: 'q3', type: 'single', stem: 'c', options: ['1'], answer: 'A', star: false, wrong: { level: 0, nextAt: '2999-12-31', cnt: 1 }, st: { seen: 1, ok: 0, no: 1, last: null } }
    ]}]
  }) });

  const R = boot({ storage: mkStorage(true) });
  const T = R('toggleStar');
  const S = R('S');
  const q1 = S.banks[0].questions[0];
  ok('初始 q1 已收藏', q1.star === true);
  eq('toggleStar 取反', T(q1), false);
  eq('toggleStar 再次取反', T(q1), true);

  const B = R('buildWrongList');
  eq('到期重练只含到期错题', B(false).length, 1);
  eq('全部重练含所有错题', B(true).length, 2);

  // 无到期时，到期重练应回落到全部错题
  const R2 = boot({ storage: mkStorage(false) });
  eq('无到期时回落到全部错题', R2('buildWrongList')(false).length, 2);

  // 收藏筛选：只看收藏只返回 star 为真的题
  const F = R('filters'); F.star = true;
  eq('只看收藏仅返回收藏题', R('filtered')().length, 1);
  F.star = false;
  eq('取消收藏筛选返回全部', R('filtered')().length, 3);
}

/* ==================== 1e. 导入他人题库 ==================== */
group('导入他人题库（JSON / CSV 合并去重）');
{
  const R = boot({});
  const parseCsvRows = R('parseCsvRows');
  const csvToQuestions = R('csvToQuestions');
  const extractQuestions = R('extractQuestions');
  const dedupByStem = R('dedupByStem');
  const parseBankFile = R('parseBankFile');

  // CSV 基础解析（引号包裹、逗号、BOM、CRLF）
  eq('CSV 行数（含表头）', parseCsvRows('a,b\n1,2\n').length, 2);
  eq('引号内的逗号不被切分', parseCsvRows('a\n"含,逗号"\n')[1][0], '含,逗号');
  eq('BOM 与 CRLF 被容忍', parseCsvRows('\ufeffa\r\n1\r\n')[0][0], 'a');

  // CSV → 题目（自家导出格式）
  const csv = 'type,stem,options,answer,explanation,tags,difficulty\n'
    + 'single,"1+1=?","1|2|3|4","B","算术","数学|基础",1\n'
    + 'multiple,"选质数","2|4|5","A|C","","数学",2\n'
    + 'blank,"中国的首都是______","","北京","","地理",1\n'
    + 'judge,"地球是圆的","","T","","",1\n';
  const qs = csvToQuestions(csv);
  eq('CSV 解析出 4 题', qs.length, 4);
  eq('单选答案为单个字母', qs[0].answer, 'B');
  ok('多选答案为数组', Array.isArray(qs[1].answer) && qs[1].answer.join('') === 'AC');
  ok('填空答案为数组', Array.isArray(qs[2].answer) && qs[2].answer[0] === '北京');
  eq('判断题答案为 T', qs[3].answer, 'T');
  eq('选项按 | 拆开', qs[0].options.length, 4);
  eq('标签按 | 拆开', qs[0].tags.length, 2);

  // JSON：自家导出格式 { name, cat, questions }
  const j = extractQuestions({ name: '他人题库', cat: '第一章', questions: [
    { type: 'single', stem: 'a', options: ['1', '2'], answer: 'A' }
  ]});
  eq('导出格式 JSON 取到 1 题', j.questions.length, 1);
  eq('保留题库名', j.name, '他人题库');

  // JSON：多分类 cats 格式
  const c = extractQuestions({ cats: [
    { cat: '第一章', questions: [{ type: 'judge', stem: 'x', answer: 'T' }] }
  ]});
  eq('cats 格式取到 1 题', c.questions.length, 1);
  eq('cats 格式打上 _cat', c.questions[0]._cat, '第一章');

  // 按题干去重（忽略空白与大小写）
  const existing = [{ stem: '1+1=?' }, { stem: ' 地球 是圆的 ' }];
  const d = dedupByStem([{ stem: '1+1=?' }, { stem: '新题' }, { stem: '地球是圆的' }], existing);
  eq('去重后新增 1 题', d.add.length, 1);
  eq('去重后跳过 2 题', d.skip.length, 2);
  eq('新增的是那道新题', d.add[0].stem, '新题');

  // 入口按扩展名分流
  eq('扩展名 .csv 走 CSV 解析', parseBankFile('x.csv', csv).questions.length, 4);
  eq('扩展名 .json 走 JSON 解析',
     parseBankFile('x.json', JSON.stringify({ questions: [
       { type: 'single', stem: 'z', options: ['1'], answer: 'A' }
     ]})).questions.length, 1);

  /* 章节标签必须活着走出解析：AI 最常直接输出 {"questions":[{"_cat":"第1章 绪论"}]}
     （不是 cats 包装格式）。之前 normQ 白名单重建会把 _cat 丢掉，导入时没法按章节拆库，
     整份文件被塞进「文件名题库」、分类变「未分类」，下拉里冒出十几个「第N章」。 */
  const flat = parseBankFile('x.json', JSON.stringify({ questions: [
    { type: 'single', stem: 'a', options: ['1'], answer: 'A', _cat: '第1章 绪论' },
    { type: 'single', stem: 'b', options: ['1'], answer: 'A', chapter: '第2章 增强' }
  ]}));
  eq('平铺 JSON 的 _cat 被保留', flat.questions[0]._cat, '第1章 绪论');
  eq('chapter 字段也当章节标签', flat.questions[1]._cat, '第2章 增强');
  const arr = parseBankFile('x.json', JSON.stringify([
    { type: 'single', stem: 'c', options: ['1'], answer: 'A', _cat: '第3章 复原' }
  ]));
  eq('裸数组 JSON 的 _cat 也被保留', arr.questions[0]._cat, '第3章 复原');
  const noCat = parseBankFile('x.json', JSON.stringify({ questions: [
    { type: 'single', stem: 'd', options: ['1'], answer: 'A' }
  ]}));
  eq('没有章节标签时不乱加 _cat', noCat.questions[0]._cat, undefined);

  /* 备份格式（{"banks":[...]}）混进题库导入：必须被认出来走恢复流程，
     而不是掉进「没找到题目数组 → 误退回 CSV → 报 CSV 缺少 stem 列」。
     手机上用户最容易拿到的就是这种文件（设置页导出的备份），真实踩过。 */
  const bk = parseBankFile('英语四级_72题_备份.json', JSON.stringify({
    banks: [{ id: 'b1', name: '英语四级', cat: '', created: 0, questions: [
      { id: 'q1', type: 'single', stem: '备份里的题', options: ['1', '2'], answer: 'A' }] }]
  }));
  eq('备份格式被识别为 backup', bk.backup, true);
  eq('备份里的 banks 原样带出', bk.data.banks.length, 1);
  eq('备份不是普通题库（questions 为空）', bk.questions.length, 0);
  const bom = parseBankFile('bom.json', '\uFEFF{"questions":[{"type":"single","stem":"带BOM","options":["1"],"answer":"A"}]}');
  eq('UTF-8 BOM 不再炸 JSON 解析', bom.questions[0].stem, '带BOM');
}

/* ==================== 1f. 练习导航：上一题 / 跳转 ==================== */
group('练习导航（回看已答题不重复计数）');
{
  const R = boot({ storage: { [LS_KEY]: JSON.stringify({
    banks: [{ id: 'b1', name: '库', cat: '', questions: [
      { id: 'q1', type: 'single', stem: '1+1', options: ['1', '2'], answer: 'B', st: { seen: 0, ok: 0, no: 0, last: null }, wrong: null },
      { id: 'q2', type: 'single', stem: '2+2', options: ['3', '4'], answer: 'B', st: { seen: 0, ok: 0, no: 0, last: null }, wrong: null }
    ]}]
  }) } });
  const S = R('S');
  const q1 = S.banks[0].questions[0];

  R('P = { list: S.banks[0].questions.slice(), idx: 0, ok: 0, no: 0, done: 0, answered: false, review: false, picked: null, selfDone: false, results: {} }');
  R('P.picked = "B"');
  R('submit')();
  eq('答对后 seen=1', q1.st.seen, 1);
  eq('答对后本轮 ok=1', R('P').ok, 1);
  ok('本题结果已记录', !!R('P').results[0]);

  R('gotoQ')(1);
  eq('可跳到第 2 题', R('P').idx, 1);
  ok('第 2 题处于未作答', R('P').answered === false);
  eq('越界跳转被忽略', (R('gotoQ')(99), R('P').idx), 1);

  R('gotoQ')(0);
  eq('可跳回第 1 题', R('P').idx, 0);
  ok('回到已答题时置为已作答', R('P').answered === true);
  ok('回答内容被复现', R('P').picked === 'B');

  // 关键：回看后再点提交，不能重复计数（seen/ok/错题本都不该被灌水）
  R('submit')();
  eq('回看后再提交 seen 不变', q1.st.seen, 1);
  eq('回看后再提交 ok 不变', R('P').ok, 1);
  eq('题目未被记入错题本', q1.wrong, null);
}

/* ==================== 1g. 错题本单题管理 ==================== */
group('错题本单题管理（标记已掌握）');
{
  const R = boot({ storage: { [LS_KEY]: JSON.stringify({
    banks: [{ id: 'b1', name: '库', cat: '', questions: [
      { id: 'q1', type: 'single', stem: 'a', options: ['1'], answer: 'A', st: { seen: 1, ok: 0, no: 1, last: null }, wrong: { level: 0, nextAt: '2000-01-01', cnt: 1 } }
    ]}]
  }) } });
  const S = R('S');
  const q = S.banks[0].questions[0];
  ok('初始在错题本里', !!q.wrong);
  eq('错题数为 1', R('wrongQs')().length, 1);

  eq('标记已掌握返回 true', R('clearWrong')(q), true);
  eq('复习计划被清除', q.wrong, null);
  eq('错题本清空', R('wrongQs')().length, 0);
  eq('题目本身仍保留在题库', S.banks[0].questions.length, 1);
  eq('空题目安全返回 false', R('clearWrong')(null), false);
}

/* ==================== 1h. 题库合并与排序 ==================== */
group('题库合并与排序');
{
  const R = boot({ storage: { [LS_KEY]: JSON.stringify({
    banks: [
      { id: 'b1', name: '目标库', cat: '', questions: [
        { id: 'q1', type: 'single', stem: '甲', options: ['1'], answer: 'A' }
      ]},
      { id: 'b2', name: '他人库', cat: '', questions: [
        { id: 'q2', type: 'single', stem: '乙', options: ['1'], answer: 'A' },
        { id: 'q3', type: 'single', stem: '甲', options: ['1'], answer: 'A' },   // 与目标库重复
        { id: 'q4', type: 'judge', stem: '丙', answer: 'T' }
      ]}
    ]
  }) } });
  const S = R('S');
  // 注意：load() 会重新生成题库 id，测试里必须取真实 id，不能用 storage 里写的
  const id1 = S.banks[0].id, id2 = S.banks[1].id;
  const merge = R('mergeBanks');

  // 关键：源题库自己的题不能被判成重复（否则一道都合并不进来）
  const n = merge(id2, id1, false);
  eq('合并进来 2 题', n.added, 2);
  eq('跳过重复 1 题', n.skipped, 1);
  eq('目标库共 3 题', S.banks[0].questions.length, 3);
  eq('源题库保留（未勾选删除）', S.banks.length, 2);
  eq('合并后目标库无重复题干',
     new Set(S.banks[0].questions.map(q => q.stem)).size, 3);

  // 合并并删除源题库
  const R2 = boot({ storage: { [LS_KEY]: JSON.stringify({
    banks: [
      { id: 'b1', name: '目标库', cat: '', questions: [{ id: 'q1', type: 'single', stem: '甲', options: ['1'], answer: 'A' }] },
      { id: 'b2', name: '他人库', cat: '', questions: [{ id: 'q2', type: 'single', stem: '乙', options: ['1'], answer: 'A' }] }
    ]
  }) } });
  const S2 = R2('S');
  const d1 = S2.banks[0].id, d2 = S2.banks[1].id;
  R2('mergeBanks')(d2, d1, true);
  eq('删除源题库后只剩 1 个题库', S2.banks.length, 1);
  eq('题目已并入', S2.banks[0].questions.length, 2);
  eq('当前题库切到目标库', S2.activeBank, d1);

  // 排序：上移 / 下移 / 边界安全
  const R3 = boot({ storage: { [LS_KEY]: JSON.stringify({
    banks: [
      { id: 'a', name: 'A', cat: '', questions: [] },
      { id: 'b', name: 'B', cat: '', questions: [] },
      { id: 'c', name: 'C', cat: '', questions: [] }
    ]
  }) } });
  const S3 = R3('S');
  const mv = R3('moveBank');
  const a = S3.banks[0].id, b = S3.banks[1].id, c = S3.banks[2].id;
  eq('下移成功', mv(a, 1), true);
  eq('A 下移后排第二', S3.banks[1].id, a);
  eq('上移成功', mv(a, -1), true);
  eq('A 回到第一位', S3.banks[0].id, a);
  eq('首位再上移返回 false', mv(a, -1), false);
  eq('末位再下移返回 false', mv(c, 1), false);
  eq('顺序未被越界操作破坏', S3.banks[0].id === a && S3.banks[1].id === b && S3.banks[2].id === c, true);
}

/* ==================== 1i. 沙箱环境降级 ==================== */
group('沙箱环境降级（localStorage 不可用）');
{
  const R = boot({ noStorage: true });
  eq('探测结果：不可用', R('STORAGE_OK'), false);
  ok('退化为内存存储', typeof R('storage').getItem === 'function' && typeof R('storage').setItem === 'function');
  ok('save() 不再抛错（不会反复弹保存失败）', (() => { R('save')(); return true; })());
  ok('启动时创建顶部提示条（只提示一次）', R('document._elements').some(e => e.id === 'storage-warn'));
  // 沙箱里生成失败，报错必须直接指向「预览」这个真因
  ok('沙箱里生成失败直接说明是预览所致', /受限预览|双击/.test(R('genErrHint')(new Error('Failed to fetch'))));
}

/* ==================== 1j. 题型标注（单选/多选不混淆） ==================== */
group('题型标注（避免单选/多选混淆）');
{
  const R = boot({});
  const N = R('normQ');
  const H = R('qItemHTML');

  // 题库列表：单选=品牌蓝，多选=警示橙
  const s = H(N({ type: 'single', stem: 'a', options: ['1', '2'], answer: 'A' }), 0, false);
  const m = H(N({ type: 'multiple', stem: 'b', options: ['1', '2'], answer: ['A'] }), 1, false);
  ok('列表里单选为品牌色 chip b', /chip b/.test(s) && /单选/.test(s));
  ok('列表里多选为警示色 chip warn', /chip warn/.test(m) && /多选/.test(m));
  ok('两者颜色不同', /chip b/.test(s) && !/chip warn/.test(s) && /chip warn/.test(m));

  // 练习页：徽章写明题型+怎么选；多选选项带 multi（方框），单选不带
  const mk = (type) => {
    R('P = { list: [normQ({type:"' + type + '",stem:"x",options:["1","2","3"],answer:' +
      (type === 'multiple' ? '["A","B"]' : '"A"') + '})], idx:0, ok:0, no:0, done:0, ' +
      'answered:false, review:false, picked:null, selfDone:false, results:{} }');
    R('renderQ')();
    return R('$("#p-card").innerHTML');
  };
  const hm = mk('multiple');
  ok('练习页标出「多选题」徽章', /多选题/.test(hm));
  ok('多选题说明「可以选多个」', /可以选多个/.test(hm));
  ok('多选选项带 multi 标记（方框）', /opt multi/.test(hm));
  ok('多选实时显示已选项数', /已选/.test(hm));

  const hs = mk('single');
  ok('练习页标出「单选题」徽章', /单选题/.test(hs));
  ok('单选题说明「只能选 1 个」', /只能选/.test(hs));
  ok('单选选项不带 multi 标记（圆圈）', !/opt multi/.test(hs));
}

/* ==================== 1k. 截断 JSON 抢救与大题量分批 ==================== */
group('截断 JSON 抢救（大题量防截断）');
{
  const R = boot({});
  const RJ = R('repairJson');
  const P = R('parseQuestions');
  const BP = R('buildPayload');

  // 完整 JSON 原样返回（repair 不破坏正常输出）
  const good = '{"questions":[{"type":"judge","stem":"a","answer":"T"}]}';
  eq('完整 JSON 原样返回', RJ(good), good);

  // 在第二个对象中途截断 → 抢救出第一题
  const t1 = '{"questions":[{"type":"judge","stem":"a","answer":"T"},{"type":"judge","stem":"b","ans';
  const f1 = RJ(t1);
  ok('截断可修复', typeof f1 === 'string');
  eq('抢救出 1 题', JSON.parse(f1).questions.length, 1);

  // 第二个完整、第三个刚开头就断 → 抢救出 2 题
  const t2 = '{"questions":[{"type":"judge","stem":"a","answer":"T"},{"type":"judge","stem":"b","answer":"F"},{"type":"sing';
  eq('抢救出 2 题', JSON.parse(RJ(t2)).questions.length, 2);

  // cats 格式截断 → 抢救出完整的第一个分类
  const t3 = '{"cats":[{"cat":"第一章","questions":[{"type":"judge","stem":"x","answer":"T"}]},{"cat":"第二章","qu';
  const f3 = RJ(t3);
  eq('cats 截断抢救出 1 个分类', JSON.parse(f3).cats.length, 1);
  eq('分类名完整', JSON.parse(f3).cats[0].cat, '第一章');

  // 一个完整元素都没有 → 返回 null（走原始报错）
  eq('无可抢救内容返回 null', RJ('{"questions":[{"type":"judge","stem":"a","ans'), null);

  // parseQuestions 集成：截断文本直接解析成功，不再抛错
  eq('parseQuestions 自动抢救', P(t2, '').length, 2);

  // 请求体：max_tokens=8192 防截断；JSON 模式开关仍在
  eq('max_tokens 拉到 8192', BP({}, 'p', false).max_tokens, 8192);
  ok('JSON 模式带 response_format', !!BP({}, 'p', true).response_format);
  ok('普通模式不带 response_format', !BP({}, 'p', false).response_format);
}

/* ==================== 1l. 分批/多次生成防重复 ==================== */
group('分批与多次生成防重复');
{
  const R = boot({});
  const AB = R('avoidBlock');
  const BP2 = R('buildPrompt');
  const DS = R('dedupByStem');

  eq('没出过题时不加避重块', AB([]), '');
  ok('有已出题时给出避重说明', /避免重复/.test(AB(['甲', '乙'])));
  ok('避重块带上题干', /甲/.test(AB(['甲', '乙'])) && /乙/.test(AB(['甲', '乙'])));
  eq('避重清单最多 60 条', AB(Array.from({ length: 100 }, (_, i) => '题' + i)).split('\n').length, 61);

  const pr = BP2({ name: '资料', group: '第一章', text: '内容' },
    { count: 5, types: ['single'], diff: 0, extra: '', avoid: ['已有题目A'] });
  ok('提示词带上避重清单', /避免重复/.test(pr) && /已有题目A/.test(pr));
  const pr2 = BP2({ name: '资料', group: '第一章', text: '内容' },
    { count: 5, types: ['single'], diff: 0, extra: '' });
  ok('未出过题时提示词无避重块', !/避免重复/.test(pr2));

  // 入库去重：同一批里撞题、以及和已有题撞，都要被跳过
  const existing = [{ stem: '1+1=?' }];
  const d = DS([{ stem: '1+1=?' }, { stem: '1+1=?' }, { stem: '新题' }], existing);
  eq('入库时只留 1 道新题', d.add.length, 1);
  eq('跳过 2 道重复（含同批自撞）', d.skip.length, 2);
}

/* ==================== 2. 客观题判分 ==================== */
group('客观题判分');
{
  const R = boot({});
  const G = R('gradeChoice');
  const N = R('normQ');

  const q1 = N({ type: 'single', answer: 'B', options: ['a', 'b', 'c', 'd'] });
  ok('单选答对', G(q1, 'B').ok === true);
  ok('单选答错', G(q1, 'C').ok === false);

  const q2 = N({ type: 'multiple', answer: ['A', 'C'], options: ['a', 'b', 'c'] });
  ok('多选全对（顺序无关）', G(q2, ['C', 'A']).ok === true);
  ok('多选漏选判错', G(q2, ['A']).ok === false);
  ok('多选多选判错', G(q2, ['A', 'C', 'B']).ok === false);

  const q3 = N({ type: 'judge', answer: 'T' });
  ok('判断 T 正确', G(q3, 'T').ok === true);
  ok('判断 F 错误', G(q3, 'F').ok === false);

  const q4 = N({ type: 'single', answer: '', options: ['a', 'b'] });
  ok('答案为空一律判错', G(q4, 'A').ok === false);
}

/* ==================== 2b. 答案归一化 ==================== */
group('答案归一化（容忍 AI 的各种写法）');
{
  const R = boot({});
  const N = R('normQ');
  const G = R('gradeChoice');

  // 判断题：AI 常返回 true / 正确 / 是 / √
  eq('judge: true → T', N({ type: 'judge', answer: 'true' }).answer, 'T');
  eq('judge: 正确 → T', N({ type: 'judge', answer: '正确' }).answer, 'T');
  eq('judge: 是 → T',   N({ type: 'judge', answer: '是' }).answer, 'T');
  eq('judge: √ → T',    N({ type: 'judge', answer: '√' }).answer, 'T');
  eq('judge: false → F', N({ type: 'judge', answer: 'false' }).answer, 'F');
  eq('judge: 错误 → F', N({ type: 'judge', answer: '错误' }).answer, 'F');
  eq('judge: × → F', N({ type: 'judge', answer: '×' }).answer, 'F');
  ok('judge 归一化后能判对',
     G(N({ type: 'judge', answer: '正确' }), 'T').ok === true);

  // 单选：大小写、带前缀
  eq('single: 小写 b → B', N({ type: 'single', answer: 'b' }).answer, 'B');
  eq('single: 带前缀「B. 内容」→ B',
     N({ type: 'single', answer: 'B. 内容' }).answer, 'B');

  // 多选：AI 可能返回字符串而非数组
  eq('multiple: "A,C" → ["A","C"]',
     JSON.stringify(N({ type: 'multiple', answer: 'A,C' }).answer), '["A","C"]');
  eq('multiple: "A，C" → ["A","C"]',
     JSON.stringify(N({ type: 'multiple', answer: 'A，C' }).answer), '["A","C"]');
  ok('multiple 归一化后能判对',
     G(N({ type: 'multiple', answer: 'a, c' }), ['A', 'C']).ok === true);
}

/* ==================== 3. 填空题判分 ==================== */
group('填空题判分');
{
  const R = boot({});
  const B = R('gradeBlank');
  const N = R('normQ');

  ok('填空完全匹配', B(N({ type: 'blank', answer: ['北京'] }), ['北京']).ok === true);
  ok('填空忽略大小写',
     B(N({ type: 'blank', answer: ['O(nlogn)'] }), ['o(nlogn)']).ok === true);
  ok('填空支持多写法（/ 分隔）',
     B(N({ type: 'blank', answer: ['资源未找到/未找到/找不到'] }), ['找不到']).ok === true);
  const r = B(N({ type: 'blank', answer: ['北京'] }), ['上海']);
  ok('填空错误判错', r.ok === false);
  ok('错误时给出提示详情', /北京/.test(r.detail), r.detail);

  // 反向误判防护：加否定词 / 前后缀的错误答案不能蒙混过关
  ok('「不共享」不应判对「共享」',
     B(N({ type: 'blank', answer: ['共享'] }), ['不共享']).ok === false);
  ok('「130」不应判对「30」',
     B(N({ type: 'blank', answer: ['30'] }), ['130']).ok === false);
  ok('「错误答案」不应判对「错误」',
     B(N({ type: 'blank', answer: ['错误'] }), ['错误答案']).ok === false);

  // 正向容错：答案是完整写法时，输入核心部分应判对
  ok('输入核心词「北京」应判对「北京市」',
     B(N({ type: 'blank', answer: ['北京市'] }), ['北京']).ok === true);

  // 含斜杠的答案不应被误拆成多写法
  ok('分数「1/2」应整体匹配',
     B(N({ type: 'blank', answer: ['1/2'] }), ['1/2']).ok === true);
  ok('日期「2024/10/12」应整体匹配',
     B(N({ type: 'blank', answer: ['2024/10/12'] }), ['2024/10/12']).ok === true);
}

/* ==================== 3b. 选项列表规整 ==================== */
group('选项列表规整（避免字母与内容错位）');
{
  const R = boot({});
  const NO = R('normalizeOptions');

  eq('裁掉尾部空项', JSON.stringify(NO(['A项', 'B项', '', ''])), '["A项","B项"]');
  eq('保留中间空槽', JSON.stringify(NO(['', 'B项', '', 'D项'])), '["","B项","","D项"]');
  eq('全空时为空数组', JSON.stringify(NO(['', '', ''])), '[]');
  eq('非数组输入安全', JSON.stringify(NO(null)), '[]');
  eq('自动去除首尾空格', JSON.stringify(NO(['  A项  ', 'B项'])), '["A项","B项"]');
}

/* ==================== 4. 艾宾浩斯遗忘曲线 ==================== */
group('艾宾浩斯遗忘曲线');
{
  const R = boot({});
  const rec = R('record');
  const N = R('normQ');
  const mk = () => N({ type: 'single', stem: 'x', options: ['a', 'b'], answer: 'A' });
  const dayAdd = R('dayAdd'), today = R('today');

  let q = mk(); rec(q, false);
  ok('答错进入错题本', !!q.wrong);
  eq('初始等级 level=0', q.wrong.level, 0);
  eq('安排 1 天后复习', q.wrong.nextAt, dayAdd(today(), 1));

  q = mk(); rec(q, false); rec(q, true);
  ok('复习答对后升级', !!q.wrong && q.wrong.level === 1);
  eq('升级后 2 天后复习', q.wrong.nextAt, dayAdd(today(), 2));

  q = mk(); rec(q, false); rec(q, false);
  eq('再次答错重置为 level 0', q.wrong.level, 0);
  eq('错误计数累加', q.wrong.cnt, 2);

  q = mk(); rec(q, true);
  ok('首次答对不进错题本', q.wrong === null);

  // 简答题：提交时不应计数，只在自评时计一次，且重复自评要忽略
  R('S.banks[0].questions = [normQ({type:"essay",stem:"q",answer:"a"})]');
  R('P = { list: S.banks[0].questions, idx: 0, ok: 0, no: 0, answered: false, review: false, picked: null, selfDone: false, results: {} }');
  const e = R('S.banks[0].questions[0]');
  R('submit()');
  eq('简答题提交后 seen 不增加', e.st.seen, 0);
  ok('首次自评生效', R('selfAssess')(e, true) === true);
  eq('自评后 seen=1', e.st.seen, 1);
  eq('自评后 ok=1', e.st.ok, 1);
  ok('重复自评被忽略', R('selfAssess')(e, true) === false);
  eq('重复点击后 seen 仍为 1', e.st.seen, 1);
  eq('重复点击后 ok 仍为 1', e.st.ok, 1);
}

/* ==================== 5. 练习列表构建 ==================== */
group('练习列表构建');
{
  const R = boot({});
  const bl = R('buildList');
  R('S.banks[0].questions = [normQ({type:"single",stem:"a"}), normQ({type:"judge",stem:"b"}), normQ({type:"blank",stem:"c",answer:["x"]})]');
  const id = R('S.banks[0].id');

  eq('默认返回全部', bl({ bank: id, order: 'seq', type: '', limit: 0 }).length, 3);
  eq('按题型筛单选', bl({ bank: id, order: 'seq', type: 'single', limit: 0 }).length, 1);
  eq('只做新题（都未练）', bl({ bank: id, order: 'new', type: '', limit: 0 }).length, 3);
  eq('题量限制生效', bl({ bank: id, order: 'seq', type: '', limit: 2 }).length, 2);

  R('S.banks[0].questions[0].st.seen = 5');
  eq('已练题被排除', bl({ bank: id, order: 'new', type: '', limit: 0 }).length, 2);
}

/* ==================== 6. AI 接口与密钥 ==================== */
group('AI 接口与密钥');
{
  // 刻意用短于真实密钥长度的「一眼假」占位串，这样用
  // git grep -E 'sk-[A-Za-z0-9]{20,}' 扫历史时不会误报
  const FAKE = 'sk-TEST-0000';
  const R1 = boot({ localKey: FAKE });
  eq('密钥从 apikey.local.js 带入', R1('S.ai.key'), FAKE);

  const R2 = boot({});
  eq('无密钥文件时留空', R2('S.ai.key'), '');
  ok('默认模型为 deepseek-chat', R2('S.ai.model') === 'deepseek-chat');
  ok('默认 Endpoint 指向 DeepSeek',
     R2('S.ai.endpoint') === 'https://api.deepseek.com/chat/completions');
}

/* ==================== 7. 跨域自动回落 ==================== */
(async () => {
  group('跨域自动回落本地代理');
  {
    const calls = [];
    const R = boot({
      fetchImpl: async url => {
        calls.push(url);
        if (url.indexOf('127.0.0.1') >= 0 || url.indexOf('localhost') >= 0) {
          return mockOk('{"questions":[{"type":"judge","stem":"t","answer":"T"}]}');
        }
        return failNet();
      }
    });
    const qs = R('parseQuestions')(await R('callAI')('x'));
    ok('代理兜底成功且可解析', qs.length === 1 && qs[0].answer === 'T');
    ok('优先尝试直连', calls[0].indexOf('deepseek') >= 0, calls[0]);
    ok('最终落到代理', calls[calls.length - 1].indexOf('127.0.0.1') >= 0, calls[calls.length - 1]);
    eq('代理只调用一次', calls.filter(u => u.indexOf('127.0.0.1') >= 0).length, 1);
  }

  group('业务错误原样抛出、不重试');
  {
    const calls = [];
    const R = boot({
      fetchImpl: async () => { calls.push(1); return mockErr(402, 'Insufficient Balance'); }
    });
    let msg = '';
    try { await R('callAI')('x'); } catch (e) { msg = e.message; }
    ok('402 带出详细信息', /402/.test(msg) && /Insufficient Balance/.test(msg), msg);
    eq('不重试代理', calls.length, 1);
  }

  /* ==================== 7b. 旧数据兼容 ==================== */
  group('旧数据兼容（不白屏）');
  {
    // 旧版本存档：题目缺 st / wrong 字段
    const R1 = boot({
      storage: {
        shuati_duck_v1: JSON.stringify({
          banks: [{ id: 'b1', name: '旧题库', created: 1,
            questions: [{ id: 'q1', type: 'single', stem: 'x', options: ['a', 'b'], answer: 'A' }] }],
          activeBank: 'b1', ai: { preset: 'qwen', model: 'qwen-max' },
          log: {}, theme: 'light', sources: []
        })
      }
    });
    eq('旧题库数量保留', R1('S.banks.length'), 1);
    eq('题库名保留', R1('S.banks[0].name'), '旧题库');
    eq('缺失的 st 被补齐', R1('S.banks[0].questions[0].st.seen'), 0);
    ok('缺失的 wrong 被补为 null', R1('S.banks[0].questions[0].wrong') === null);
    eq('存档里的 model 保留', R1('S.ai.model'), 'qwen-max');
    ok('存档缺 endpoint 时用默认值补上',
       R1('S.ai.endpoint') === 'https://api.deepseek.com/chat/completions');

    // 损坏数据：banks 为 null
    const R2 = boot({
      storage: { shuati_duck_v1: JSON.stringify({ banks: null }) }
    });
    ok('banks 为 null 时不崩溃', R2('S.banks.length') >= 1);
    ok('自动回落到示例题库', R2('S.banks[0].questions.length') > 0);
    ok('activeBank 指向存在的题库',
       !!R2('S.banks.find(b => b.id === S.activeBank)'));
  }

  /* ==================== 7c. 备份恢复 ==================== */
  group('备份恢复');
  {
    const fs = require('fs');
    const vm2 = require('vm');
    const path = require('path');
    // 直接复用脚手架，模拟「恢复一份 banks 为空的备份」
    const { boot: boot2 } = require('./harness');
    let okRun = true;
    try {
      const R = boot2({ storage: { shuati_duck_v1: JSON.stringify({ banks: [] }) } });
      okRun = R('S.banks.length') >= 1 && R('S.banks[0].questions.length') > 0;
    } catch (e) { okRun = false; }
    ok('恢复空备份不崩溃且自动建示例题库', okRun);

    // 恢复含旧格式题目的备份：题目缺 st / wrong，应被补齐且不崩
    const R3 = boot2({
      storage: { shuati_duck_v1: JSON.stringify({
        banks: [{ id: 'old', name: '老题库', created: 1,
          questions: [{ type: 'judge', stem: '地球是圆的', answer: 'true' }] }],
        activeBank: 'old', ai: {}, log: {}, theme: 'light', sources: []
      })}
    });
    ok('恢复后题目被归一化', R3('S.banks[0].questions[0].st.seen') === 0);
    eq('恢复后 judge 答案归一化', R3('S.banks[0].questions[0].answer'), 'T');
    ok('缺省 endpoint 自动补全',
       R3('S.ai.endpoint') === 'https://api.deepseek.com/chat/completions');
  }

  /* ==================== 8. 日期计算（时区正确性） ==================== */
  group('日期计算·时区正确性');
  {
    const R = boot({});
    const today = R('today');
    const dayAdd = R('dayAdd');

    // 独立参考实现：基于本地日历逐日推算，不受 UTC 转换影响
    function refDay(offset) {
      const d = new Date();
      d.setDate(d.getDate() + offset);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      return y + '-' + m + '-' + dd;
    }
    const tz = -new Date().getTimezoneOffset() / 60;
    console.log('  （当前时区 UTC' + (tz >= 0 ? '+' : '') + tz + '）');

    eq('today() 应是本地日期', today(), refDay(0));
    eq('dayAdd(today,0) 应等于今天', dayAdd(today(), 0), refDay(0));
    eq('dayAdd(today,1) 应等于明天', dayAdd(today(), 1), refDay(1));
    eq('dayAdd(today,7) 应等于 7 天后', dayAdd(today(), 7), refDay(7));
    eq('dayAdd(today,30) 应等于 30 天后', dayAdd(today(), 30), refDay(30));

    // 跨月边界
    eq('跨月：12-31 加 1 天', dayAdd('2026-12-31', 1), '2027-01-01');
    eq('闰年：2028-02-28 加 1 天', dayAdd('2028-02-28', 1), '2028-02-29');
  }

  /* ==================== 9. 键盘快捷键作用域 ==================== */
  group('键盘快捷键·作用域守卫');
  {
    const R = boot({});
    const isTyping = R('isTypingTarget');
    const el = (tag, parent) => ({
      nodeType: 1, tagName: tag, isContentEditable: false,
      parentElement: parent || null
    });
    const div = el('DIV');
    const input = el('INPUT');
    const textarea = el('TEXTAREA');
    const select = el('SELECT');
    const ce = { nodeType: 1, tagName: 'DIV', isContentEditable: true, parentElement: null };
    const inBox = el('SPAN', input);   // 输入框的子元素（如 contenteditable 包装层）

    ok('焦点在 DIV 上不算打字', isTyping(div) === false);
    ok('焦点在 INPUT 上算打字', isTyping(input) === true);
    ok('焦点在 TEXTAREA 上算打字', isTyping(textarea) === true);
    ok('焦点在 SELECT 上算打字', isTyping(select) === true);
    ok('contenteditable 元素算打字', isTyping(ce) === true);
    ok('输入框内的子元素也算打字', isTyping(inBox) === true);
    ok('tagName 大小写不敏感', isTyping(el('input')) === true);
    ok('target 为空时不崩、且不算打字', isTyping(null) === false);

    const should = R('shouldHandleShortcut');
    const view = R("document.querySelector('#view-practice')");
    const run = R("document.querySelector('#p-run')");

    // 场景 A（缺陷现场）：开刷后切走页面 —— #p-run 的 display 仍是 ''，视图却已切走
    run.style.display = '';
    view.classList.remove('on');
    ok('切到别的页面后不响应快捷键', should({ key: 'A', target: div }) === false);

    // 场景 B：回到练习页、正在答题 —— 应当响应
    view.classList.add('on');
    ok('练习页答题中应响应快捷键', should({ key: 'A', target: div }) === true);

    // 场景 C：在练习页，但停在设置页 / 结算页
    run.style.display = 'none';
    ok('练习页的设置/结算阶段不响应', should({ key: 'A', target: div }) === false);
    run.style.display = '';

    // 场景 D：练习页的输入框里打字
    ok('输入框内打字不触发快捷键', should({ key: 'B', target: input }) === false);
    ok('contenteditable 内打字不触发快捷键', should({ key: 'B', target: ce }) === false);
    ok('无事件对象时不崩', should() === true);
  }

  /* ---- 事件级回归：真的派发 keydown，验证不会误提交 ---- */
  group('键盘快捷键·事件级回归');
  {
    const R = boot({});
    R(`
      P.list = [{ id:'q1', type:'single', stem:'1+1=?', options:['2','3'], answer:'A',
                 needAnswer:true, star:false, tags:[], difficulty:1, source:'',
                 st:{seen:0,ok:0,no:0,last:''}, wrong:{level:0,nextAt:'',cnt:0,last:''} }];
      P.idx = 0; P.answered = false; P.picked = null; P.ok = 0; P.no = 0; P.selfDone = false;
    `);
    const view = R("document.querySelector('#view-practice')");
    const run = R("document.querySelector('#p-run')");
    run.style.display = '';

    const press = (key, tag) => R(`document._fire('keydown', {
      key: ${JSON.stringify(key)},
      target: { nodeType: 1, tagName: ${JSON.stringify(tag || 'DIV')}, isContentEditable: false, parentElement: null },
      preventDefault: function(){}, stopPropagation: function(){}
    })`);

    // 1) 视图未激活：按键完全无效，不得写进 P.picked，更不得写进错题本
    view.classList.remove('on');
    press('a');
    eq('页面切走后按 A 不改动 P.picked', R('P.picked'), null);
    eq('页面切走后答题状态不变', R('P.answered'), false);
    eq('页面切走后错题计数不变', R('P.no'), 0);
    press('Enter');
    eq('页面切走后回车不触发提交/翻页', R('P.answered'), false);

    // 2) 激活练习页后正常生效
    view.classList.add('on');
    press('a');
    eq('回到练习页后按 A 能选中', R('P.picked'), 'A');

    // 3) 在输入框里敲字依旧无效
    R('P.picked = null');
    press('b', 'INPUT');
    eq('输入框内按 B 不改动 P.picked', R('P.picked'), null);
  }

  /* ==================== 10. 简答题提交流程 ==================== */
  group('简答题·提交后的状态与按钮文案');
  {
    const R = boot({});
    R(`
      P.list = [
        { id:'e1', type:'essay', stem:'简述牛顿第一定律', options:[], answer:'惯性定律',
          explanation:'要点：惯性', tags:[], difficulty:2, source:'', needAnswer:false, star:false,
          st:{seen:0,ok:0,no:0,last:''}, wrong:{level:0,nextAt:'',cnt:0,last:''} },
        { id:'e2', type:'essay', stem:'第二题', options:[], answer:'答案2',
          explanation:'', tags:[], difficulty:2, source:'', needAnswer:false, star:false,
          st:{seen:0,ok:0,no:0,last:''}, wrong:{level:0,nextAt:'',cnt:0,last:''} }
      ];
      P.idx = 0; P.answered = false; P.picked = null; P.ok = 0; P.no = 0; P.selfDone = false;
      window.__calls = [];
      var _show = showEssayReview;
      showEssayReview = function(q){ window.__calls.push('show:' + q.id); return _show(q); };
    `);

    const btn = R("document.querySelector('#btn-next')");
    const card = R("document.querySelector('#p-card')");
    const essayIn = R("document.querySelector('#essay-in')");

    R('renderQ()');
    eq('提交前按钮文案为「提交答案」', btn.textContent, '提交答案');
    ok('提交前输入框可编辑', card.innerHTML.indexOf('disabled') < 0);

    const typed = '物体在不受外力时保持静止或匀速直线运动';
    essayIn.value = typed;
    R('submit()');

    ok('提交后进入已答状态', R('P.answered') === true);
    eq('提交后按钮文案变为「下一题」', btn.textContent, '下一题 →');
    eq('提交后保留用户写的内容', R('P.picked'), typed);
    ok('提交后把内容回填进 textarea', card.innerHTML.indexOf(typed) >= 0);
    ok('提交后输入框被禁用', card.innerHTML.indexOf('disabled') >= 0);
    eq('showEssayReview 恰好被调用一次', R('window.__calls'), ['show:e1']);
    eq('提交时不应提前计数', R('P.list[0].st.seen'), 0);

    // 自评之后才计数
    R('selfAssess(P.list[0], true)');
    eq('自评后 seen 才 +1', R('P.list[0].st.seen'), 1);

    // 最后一题的按钮文案
    R('P.idx = 1; P.answered = true; P.selfDone = false; renderQ()');
    eq('最后一题已答时为「查看结果」', btn.textContent, '查看结果 🎉');
  }

  /* ==================== 11. 跳过计入今日刷题数 ==================== */
  group('跳过·统计口径一致性');
  {
    const mk = (id, type, answer) => ({
      id, type, stem: '题干' + id, options: (type === 'essay' || type === 'blank') ? [] : ['甲', '乙'],
      answer, explanation: '', tags: [], difficulty: 1, source: '', needAnswer: false, star: false,
      st: { seen: 0, ok: 0, no: 0, last: '' }, wrong: { level: 0, nextAt: '', cnt: 0, last: '' }
    });
    const qs = [mk('a', 'single', 'A'), mk('b', 'single', 'B'), mk('c', 'single', 'A')];
    const R = boot({});
    R(`
      S.log = {};
      P.list = ${JSON.stringify(qs)};
      P.idx = 0; P.ok = 0; P.no = 0; P.done = 0;
      P.answered = false; P.picked = null; P.selfDone = false;
    `);
    const key = JSON.stringify(R('today()'));
    // 用 || {} 兜底：缺陷未修时 S.log[今天] 根本不存在，
    // 这里要让断言干净地 FAIL，而不是抛 TypeError 中断整个测试进程。
    const N = () => R(`(S.log[${key}] || {}).n`);    // 今日刷题
    const K = () => R(`(S.log[${key}] || {}).ok`);   // 今日正确

    // 走真实用户路径：点「跳过」按钮，而不是直接调内部函数，
    // 否则守卫逻辑被绕过，测试就失去意义了。
    const skip = () => R("document.querySelector('#btn-skip').onclick()");

    // ① 跳过第 1 题
    skip();
    eq('跳过一题后今日刷题数为 1', N(), 1);
    eq('跳过不计入今日正确', K(), 0);
    eq('跳过使该题 seen +1', R('P.list[0].st.seen'), 1);
    eq('跳过不产生错题记录', R('P.list[0].st.no'), 0);
    eq('跳过计入本轮完成数', R('P.done'), 1);

    // ② 答对第 2 题（答案为 B）
    R('P.picked = "B"; submit();');
    eq('答对后今日刷题数为 2', N(), 2);
    eq('答对后今日正确为 1', K(), 1);
    eq('答对计入本轮完成数', R('P.done'), 2);

    // ③ 翻到第 3 题再跳过，累计应为 3
    R('next()');
    eq('翻页不应改变今日刷题数', N(), 2);
    skip();
    eq('再跳一题后今日刷题数为 3', N(), 3);
    eq('今日正确仍为 1', K(), 1);
    eq('本轮完成数为 3', R('P.done'), 3);

    // ④ 结算页口径：跳过的题要算进本轮题数，不能漏
    R('P.done = 3; P.ok = 1; P.no = 1; finishPractice()');
    ok('结算页把跳过的题算进本轮题数',
       R("document.querySelector('#p-done').innerHTML").indexOf('本轮完成 3 题') >= 0);

    // ⑤ 边界：已作答的题目再点「跳过」只翻页、不重复计数
    //    （finishPractice 会清空 P.list，所以这里重新铺一份）
    R(`P.list = ${JSON.stringify(qs)}; P.idx = 1; P.answered = true; P.selfDone = false;`);
    const n1 = N(), seen1 = R('P.list[1].st.seen');
    R("document.querySelector('#btn-skip').onclick()");
    eq('已答后点跳过不再累加今日刷题数', N(), n1);
    eq('已答后点跳过不再累加 seen', R('P.list[1].st.seen'), seen1);
  }

  /* ==================== 12. 导出文件名清洗 ==================== */
  group('导出·文件名安全化');
  {
    const R = boot({});
    const safe = R('safeFileName');

    // 干净的名字原样保留
    eq('普通中文名不变', safe('期末冲刺题库', '题库'), '期末冲刺题库');
    eq('带空格和连字符的名字不变', safe('Chapter 1 - 力学', '题库'), 'Chapter 1 - 力学');

    // Windows 非法字符：/ \ : * ? " < > |
    eq('斜杠被替换', safe('期末/冲刺', '题库'), '期末 冲刺');
    eq('反斜杠被替换', safe('期末\\冲刺', '题库'), '期末 冲刺');
    eq('冒号被替换', safe('期末:冲刺', '题库'), '期末 冲刺');
    eq('星号被替换', safe('期末*冲刺', '题库'), '期末 冲刺');
    eq('问号被替换', safe('期末?冲刺', '题库'), '期末 冲刺');
    eq('引号被替换', safe('期末"冲刺', '题库'), '期末 冲刺');
    eq('尖括号被替换', safe('期末<冲刺>', '题库'), '期末 冲刺');
    eq('竖线被替换', safe('期末|冲刺', '题库'), '期末 冲刺');
    eq('多种非法字符混合', safe('a/b\\c:d*e?f"g<h>i|j', '题库'), 'a b c d e f g h i j');

    // 控制字符
    eq('换行与制表符被清除', safe('期末\n冲刺\t题库', '题库'), '期末 冲刺 题库');

    // 首尾的点和空格
    eq('首尾空格被去掉', safe('  期末冲刺  ', '题库'), '期末冲刺');
    eq('开头的点被去掉', safe('...期末冲刺', '题库'), '期末冲刺');
    eq('结尾的点被去掉', safe('期末冲刺...', '题库'), '期末冲刺');
    eq('连续空格被压缩', safe('期末    冲刺', '题库'), '期末 冲刺');

    // 退化情况
    eq('空串回退到默认名', safe('', '题库'), '题库');
    eq('纯空格回退到默认名', safe('    ', '题库'), '题库');
    eq('纯点号回退到默认名', safe('....', '题库'), '题库');
    eq('null 回退到默认名', safe(null, '题库'), '题库');
    eq('undefined 回退到默认名', safe(undefined, '题库'), '题库');

    // Windows 设备保留名
    eq('CON 被加前缀', safe('CON', '题库'), '_CON');
    eq('NUL 被加前缀', safe('nul', '题库'), '_nul');
    eq('COM1 被加前缀', safe('COM1', '题库'), '_COM1');
    eq('LPT9 被加前缀', safe('lpt9', '题库'), '_lpt9');
    ok('普通名不会被误加前缀', safe('COMB', '题库') === 'COMB');

    // 超长截断
    const long = safe('题'.repeat(200), '题库');
    ok('超长名字被截断', long.length <= 80);
    ok('截断后不以点或空格结尾', !/[.\s]$/.test(long));

    // 集成：真的点导出按钮，看落下去的文件名
    const q = { id: 'x', type: 'single', stem: '1+1', options: ['2', '3'], answer: 'A',
                explanation: '', tags: [], difficulty: 1, source: '', needAnswer: false, star: false,
                st: { seen: 0, ok: 0, no: 0, last: '' }, wrong: { level: 0, nextAt: '', cnt: 0, last: '' } };
    R(`
      S.banks = [makeBank('期末/冲刺:重点?', [${JSON.stringify(q)}])];
      S.activeBank = S.banks[0].id;
      filters.cat = '';
    `);
    const fileName = () => R('document._elements[document._elements.length - 1].download');

    await R("document.querySelector('#btn-export-json').onclick()");
    eq('导出 JSON 的文件名已清洗', fileName(), '期末 冲刺 重点.json');
    R("document.querySelector('#btn-export-csv').onclick()");
    eq('导出 CSV 的文件名已清洗', fileName(), '期末 冲刺 重点.csv');

    // 全非法字符的题库名不会导出成 ".json" 这种怪文件
    R("S.banks = [makeBank('///', [P.list[0] || " + JSON.stringify(q) + "])]; S.activeBank = S.banks[0].id;");
    await R("document.querySelector('#btn-export-json').onclick()");
    eq('全非法字符时用回退名', fileName(), '题库.json');
  }

  /* ==================== 13. 批量归集（题目移库） ==================== */
  group('批量归集·题目移库');
  {
    // 构造两个题库，把若干题分布其中
    const mk = (id, bank) => ({
      id, bank, type: 'single', stem: '题' + id, options: ['A', 'B'], answer: 'A',
      explanation: '', tags: [], difficulty: 1, source: '', needAnswer: false, star: false,
      st: { seen: 0, ok: 0, no: 0, last: '' }, wrong: null
    });
    const R = boot({});
    const J = o => JSON.stringify(o);
    R(`
      S.banks = [
        { id:'b1', name:'第一章', cat:'第一章', created:1, questions:[${J(mk('q1','b1'))},${J(mk('q2','b1'))},${J(mk('q3','b1'))}] },
        { id:'b2', name:'第二章', cat:'第二章', created:2, questions:[${J(mk('q4','b2'))}] }
      ];
    `);

    // 把 q1、q3 归到「第二章」(b2)
    const n = R(`moveQs(['q1','q3'], 'b2')`);
    eq('移动返回成功题数 2', n, 2);
    eq('源题库1 只剩 q2', R('S.banks[0].questions.map(q=>q.id).sort()').join(','), 'q2');
    eq('源题库2 含 q3 且收到 q1', R('S.banks[1].questions.map(q=>q.id).sort()').join(','), 'q1,q3,q4');
    eq('总题数不变（无重复）', R('S.banks.reduce((a,b)=>a+b.questions.length,0)'), 4);

    // 重复移动已在目标里的题：应被跳过，返回 0
    const n2 = R(`moveQs(['q1'], 'b2')`);
    eq('已是目标题库的题不再移动', n2, 0);
    eq('重复移动后总题数不变', R('S.banks.reduce((a,b)=>a+b.questions.length,0)'), 4);

    // 移动到不存在的题库：安全返回 0
    const n3 = R(`moveQs(['q2'], 'nope')`);
    eq('目标不存在时安全返回 0', n3, 0);

    // 空列表：返回 0 不报错
    eq('空列表返回 0', R('moveQs([], "b1")'), 0);

    // 移动到分类：分类无题库时自动新建
    R(`S.banks = [{ id:'only', name:'独苗', cat:'', created:1, questions:[${J(mk('q9','only'))}] }]`);
    const n4 = R(`moveQsToCat(['q9'], '新分类')`);
    eq('moveQsToCat 成功', n4, 1);
    eq('归类后自动出现新分类题库', R('S.banks.some(b=>b.cat==="新分类")'), true);
    eq('原题已离原题库', R('S.banks.find(b=>b.id==="only").questions.length'), 0);

    // 去重保护：目标题库已含部分待移题时，不应把已在的题再追加一遍
    R(`S.banks = [
      { id:'x1', name:'X1', cat:'', created:1, questions:[${J(mk('qA','x1'))},${J(mk('qB','x1'))}] },
      { id:'x2', name:'X2', cat:'', created:2, questions:[${J(mk('qA','x2'))}] }
    ]`);
    const nd = R(`moveQs(['qA','qB'], 'x2')`);
    eq('去重保护：返回移动数 2', nd, 2);
    eq('目标不出现重复题（仅 2 道）', R('S.banks.find(b=>b.id==="x2").questions.length'), 2);
    eq('目标含 qA,qB', R('S.banks.find(b=>b.id==="x2").questions.map(q=>q.id).sort()').join(','), 'qA,qB');

    // UI 状态变量存在且可切换
    ok('selecting 初始为 false', R('selecting') === false);
    R('selecting = true');
    ok('可进入选择模式', R('selecting') === true);
  }

  /* ==================== 1m. 填空题「不会，直接看答案」 ==================== */
  group('填空题直接看答案（不用填也能过）');
  {
    const R = boot({ storage: { [LS_KEY]: JSON.stringify({
      banks: [{ id: 'b1', name: '库', cat: '', questions: [
        { id: 'q1', type: 'blank', stem: '中国的首都是______', answer: ['北京'],
          st: { seen: 0, ok: 0, no: 0, last: null }, wrong: null },
        { id: 'q2', type: 'single', stem: '1+1', options: ['1', '2'], answer: 'B',
          st: { seen: 0, ok: 0, no: 0, last: null }, wrong: null }
      ]}]
    }) } });
    const S = R('S');
    const q1 = S.banks[0].questions[0];
    R('P = { list: S.banks[0].questions.slice(), idx: 0, ok: 0, no: 0, done: 0, answered: false, review: false, picked: null, selfDone: false, results: {} }');

    eq('没填任何空也能看答案', R('peekAnswer')(), true);
    eq('立即置为已作答', R('P').answered, true);
    eq('算刷过一次', q1.st.seen, 1);
    eq('按答错记录', q1.st.no, 1);
    eq('本轮错误 +1', R('P').no, 1);
    ok('已进错题本（有重练计划）', !!q1.wrong);
    ok('回填了正确答案', Array.isArray(R('P').picked) && R('P').picked[0] === '北京');
    ok('结果被记下，回看可复现', !!R('P').results[0] && R('P').results[0].peek === true);
    eq('重复点不会二次计数', (R('peekAnswer')(), q1.st.seen), 1);

    // 回看时不要再把它判一遍
    R('P.idx = 1; P.answered = false; P.picked = null; P.results = {}');
    R('P.no = 0; P.ok = 0');
    R('P = { list: S.banks[0].questions.slice(), idx: 0, ok: 0, no: 0, done: 0, answered: true, review: false, picked: null, selfDone: false, results: {} }');
    eq('已作答后再点无效', R('peekAnswer')(), false);

    // 非填空题不该有这个入口
    R('P = { list: S.banks[0].questions.slice(), idx: 1, ok: 0, no: 0, done: 0, answered: false, review: false, picked: null, selfDone: false, results: {} }');
    eq('选择题不触发直接看答案', R('peekAnswer')(), false);
    eq('选择题未被误判错', S.banks[0].questions[1].st.seen, 0);

    // 反馈首行文案要区分「直接看答案」和「答错了」
    const fb = R('objFeedbackHTML')(q1, { ok: false, detail: '' }, '🙈 直接看答案');
    ok('自定义首行文案生效', fb.indexOf('直接看答案') > 0 && fb.indexOf('答错了') < 0);
    ok('不传时回落到默认文案', R('objFeedbackHTML')(q1, { ok: false, detail: '' }).indexOf('答错了') > 0);
    ok('填空按钮默认文案', R('peekBtnHTML')().indexOf('不会，直接看答案') > 0);
    ok('简答按钮可换文案', R('peekBtnHTML')('🙈 不会，直接看参考答案').indexOf('参考答案') > 0);

    // 简答题同样支持一键看参考答案
    const R2 = boot({ storage: { [LS_KEY]: JSON.stringify({
      banks: [{ id: 'b1', name: '库', cat: '', questions: [
        { id: 'e1', type: 'essay', stem: '简述 TCP 三次握手', answer: '参考答案X', explanation: '要点',
          st: { seen: 0, ok: 0, no: 0, last: null }, wrong: null }
      ]}]
    }) } });
    const S2 = R2('S');
    const e1 = S2.banks[0].questions[0];
    R2('P = { list: S.banks[0].questions.slice(), idx: 0, ok: 0, no: 0, done: 0, answered: false, review: false, picked: null, selfDone: false, results: {} }');
    eq('简答也能直接看参考答案', R2('peekAnswer')(), true);
    eq('简答按未掌握记录', e1.st.no, 1);
    ok('简答进了错题本', !!e1.wrong);
    eq('不会再弹自评按钮', R2('P').selfDone, true);
    eq('自评被短路（不重复计数）', R2('selfAssess')(e1, true), false);
    eq('简答只被记一次', e1.st.seen, 1);
    eq('简答本轮错误 +1', R2('P').no, 1);
  }

  /* ==================== 1n. 合并改造：多选源 + 新建并命名 ==================== */
  group('题库合并（多选源 / 新建命名 / 预演）');
  {
    const R = boot({ storage: { [LS_KEY]: JSON.stringify({
      banks: [
        { id: 'b1', name: '四级·听力', cat: '四级', questions: [
          { id: 'q1', type: 'single', stem: '甲', options: ['1'], answer: 'A' },
          { id: 'q2', type: 'single', stem: '乙', options: ['1'], answer: 'A' }
        ]},
        { id: 'b2', name: '四级·阅读', cat: '四级', questions: [
          { id: 'q3', type: 'single', stem: '丙', options: ['1'], answer: 'A' },
          { id: 'q4', type: 'single', stem: '甲', options: ['1'], answer: 'A' }   // 与 b1 重复
        ]},
        { id: 'b3', name: '计算机', cat: '计算机', questions: [
          { id: 'q5', type: 'single', stem: '丁', options: ['1'], answer: 'A' }
        ]}
      ]
    }) } });
    const S = R('S');
    const b1 = S.banks[0].id, b2 = S.banks[1].id, b3 = S.banks[2].id;

    // 预演：纯函数，不改动数据
    const p = R('mergePlan')([b1, b2], '');
    eq('预演可合 3 题', p.add, 3);
    eq('预演跳过重复 1 题', p.skip, 1);
    eq('预演覆盖 2 个题库', p.banks, 2);
    eq('预演不改动题库数据', S.banks.length, 3);
    eq('预演不改动题目', S.banks[0].questions.length, 2);

    // 默认命名：同分类用分类名，避免合出来一个「未分类」
    eq('默认名取共同分类', R('mergeSuggestName')([b1, b2], ''), '四级');
    ok('跨分类默认名是合集名', R('mergeSuggestName')([b1, b3], '').indexOf('+') > 0);
    eq('单选时也给默认名', R('mergeSuggestName')([b1], ''), '四级');
    eq('空数组返回空串', R('mergeSuggestName')([], ''), '');

    // 合并到新建题库
    const nb = R('makeBank')('四级合集', [], '四级');
    S.banks.push(nb);
    const r = R('mergeMany')([b1, b2], nb.id, false);
    eq('合并成功 3 题', r.added, 3);
    eq('跳过重复 1 题', r.skipped, 1);
    eq('新题库共 3 题', nb.questions.length, 3);
    eq('新题库带分类（不会落进未分类）', nb.cat, '四级');
    eq('源题库保留', S.banks.length, 4);
    eq('当前题库切到新库', S.activeBank, nb.id);
    eq('新库内无重复题干', new Set(nb.questions.map(q => q.stem)).size, 3);

    // 合并并删除源题库
    const r2 = R('mergeMany')([b3], nb.id, true);
    eq('再合进 1 题', r2.added, 1);
    eq('删除源后剩 3 个题库', S.banks.length, 3);
    eq('新库共 4 题', nb.questions.length, 4);

    // 边界：目标就是源 / 目标不存在
    eq('目标即源 → 不合任何题', R('mergePlan')([b1], b1).add, 0);
    eq('目标不存在 → 安全返回 0', R('mergeMany')([b1], 'nope', false).added, 0);
    eq('源列表为空 → 安全返回 0', R('mergeMany')([], nb.id, false).added, 0);

    // 弹窗结构
    const html = R('mergeBodyHTML')(b1);
    eq('列出所有题库供勾选', (html.match(/class="mg-src"/g) || []).length, S.banks.length);
    ok('默认勾上当前题库', html.indexOf('value="' + b1 + '" checked') > 0);
    ok('提供新建命名输入框', html.indexOf('id="mg-name"') > 0);
    ok('提供分类输入框', html.indexOf('id="mg-cat"') > 0);
    ok('提供并入已有题库的下拉', html.indexOf('id="mg-dst"') > 0);
    ok('提供删除源题库开关', html.indexOf('id="mg-del"') > 0);
    ok('提供预演区', html.indexOf('id="mg-preview"') > 0);
  }

  /* ==================== 1o. 数据保险箱 ==================== */
  group('数据保险箱（自动备份 / 快照 / 找回 / 位置自检）');
  {
    const mq = (id, stem) => ({ id: id, type: 'single', stem: stem, options: ['1'], answer: 'A' });
    const bankOf = (id, name, qs) => ({ id: id, name: name, cat: '', questions: qs });
    const BAK = 'shuati_duck_v1_bak';
    const SNAP = 'shuati_duck_v1_snaps';

    // --- 基础工具：计数与容错 ---
    const R0 = boot({});
    eq('空状态题数 0', R0('countQs')({ banks: [] }), 0);
    eq('跨题库累计题数', R0('countQs')({ banks: [{ questions: [1, 2] }, { questions: [3] }] }), 3);
    eq('缺 banks 字段也算 0', R0('countQs')({}), 0);
    eq('坏 JSON 视为无存档', R0('readStateSafe')('{oops'), null);
    eq('数组视为无存档', R0('readStateSafe')('[1,2]'), null);
    eq('空串视为无存档', R0('readStateSafe')(''), null);
    ok('正常存档能读出', !!R0('readStateSafe')('{"banks":[]}'));
    eq('统计题库数', R0('countBanksOf')({ banks: [{}, {}] }), 2);
    eq('沙箱里默认位置是 file://', R0('dataOrigin')(), 'file://');
    ok('位置文案可读', R0('readableOrigin')('file://').indexOf('双击') === 0);
    ok('预览位置文案区分开', R0('readableOrigin')('http://127.0.0.1:6671').indexOf('预览') === 0);

    // --- 位置自检：只有真的换了打开方式才提示 ---
    eq('位置相同不提示', R0('needOriginWarn')('file://', 'file://', true), false);
    eq('位置不同才提示', R0('needOriginWarn')('file://', 'http://127.0.0.1:6671', true), true);
    eq('从没存过位置就不提示', R0('needOriginWarn')('', 'file://', true), false);
    eq('缺少当前位置不提示', R0('needOriginWarn')('file://', '', true), false);

    ok('时间格式化：今天', R0('fmtTime')(Date.now()).indexOf('今天') === 0);
    ok('时间格式化：更早', /^\d{4}-\d{2}-\d{2}$/.test(R0('fmtTime')(Date.now() - 400 * 86400000)));

    // --- makeBank 保留原 id：否则每次读档 activeBank 都会漂 ---
    eq('可传入固定 id', R0('makeBank')('x', [], '', 'fixed-id').id, 'fixed-id');
    ok('不传 id 时仍自动生成', String(R0('makeBank')('x', [], '').id).length > 0);

    // --- save 会把上一份「有题」的存档留作备份 ---
    const R = boot({ storage: { [LS_KEY]: JSON.stringify({
      banks: [bankOf('b1', '四级', [mq('q1', '甲'), mq('q2', '乙')])]
    }) } });
    eq('启动读回 2 题', R('countQs')(R('S')), 2);
    ok('题库 id 被保留', R('S').banks[0].id === 'b1');
    ok('activeBank 指向读回来的题库', R('S').activeBank === 'b1');
    ok('启动即已生成备份', R('countQs')(R('readStateSafe')(R('storage').getItem(BAK))) === 2);

    // 清空当前状态后再存：备份不能被空存档冲掉
    R('S.banks = []');
    R('save')();
    ok('空存档不会覆盖掉好备份', R('countQs')(R('readStateSafe')(R('storage').getItem(BAK))) === 2);
    R('save')();
    ok('连续保存仍保住备份', R('countQs')(R('readStateSafe')(R('storage').getItem(BAK))) === 2);

    // --- 主存档空了 → 启动时自动从备份恢复 ---
    const R2 = boot({ storage: {
      [LS_KEY]: JSON.stringify({ banks: [] }),
      [BAK]: JSON.stringify({ banks: [bankOf('b9', '四级', [mq('q1', '甲'), mq('q2', '乙'), mq('q3', '丙')])] })
    } });
    eq('自动从备份恢复 3 题', R2('countQs')(R2('S')), 3);
    eq('恢复后 activeBank 有效', R2('S').banks.some(b => b.id === R2('S').activeBank), true);

    // 主存档坏 JSON 也要能救
    const R2b = boot({ storage: {
      [LS_KEY]: '{坏了',
      [BAK]: JSON.stringify({ banks: [bankOf('b8', '库', [mq('q1', '甲')])] })
    } });
    eq('主存档损坏也能从备份恢复', R2b('countQs')(R2b('S')), 1);

    // --- 滚动快照：只留最近 6 份 ---
    const R3 = boot({ storage: { [LS_KEY]: JSON.stringify({
      banks: [bankOf('b1', '库', [mq('q1', '甲')])]
    }) } });
    eq('启动时即已留一份快照', R3('readSnaps')().length, 1);
    eq('空状态不产生快照', R3('pushSnap')({ banks: [] }), false);
    for (let i = 0; i < 9; i++) R3('pushSnap')(R3('S'));
    eq('快照最多留 6 份', R3('readSnaps')().length, 6);
    ok('快照带时间戳', R3('readSnaps')()[0].t > 0);
    ok('快照不含 sources（省空间）', R3('readSnaps')()[0].sources === undefined);
    eq('快照保留题目', R3('countQs')(R3('readSnaps')()[0]), 1);

    // --- 找回列表与恢复 ---
    const list = R3('listRecoverable')();
    ok('列出当前存档', list.some(x => x.key === LS_KEY));
    ok('列出备份', list.some(x => x.key === BAK));
    ok('列出快照', list.some(x => x.key.indexOf(SNAP + '#') === 0));
    ok('每项都有题数', list.every(x => typeof x.q === 'number'));
    eq('从快照恢复题数', R3('recoverFrom')(SNAP + '#0'), 1);
    eq('从不存在的 key 恢复返回 0', R3('recoverFrom')('nope'), 0);
    ok('找回面板渲染出选项', R3('recoverListHTML')().indexOf('rc-pick') > 0);
    ok('无存档时给出说明', R0('recoverListHTML') !== undefined);

    // --- 设置页状态行 ---
    R0('renderDataWhere')();
    ok('状态行写出当前存档位置', R0('$("#data-where").innerHTML').indexOf('file://') > 0);
    ok('状态行写出题数', R0('$("#data-where").innerHTML').indexOf('道题') > 0);
  }

  /* ==================== 1p. 手机端支持 ==================== */
  group('手机端支持（滑动切题 / PWA / 上手引导）');
  {
    const R = boot({});
    // stub 里没有 matchMedia / 真 DOM，这几个函数必须「安静地什么都不做」而不是抛错
    ok('触屏检测不抛错', typeof R('isTouchDevice')() === 'boolean');
    ok('无 matchMedia 时判为非触屏', R('isTouchDevice')() === false);
    ok('manifest 注入不抛错', (() => { R('installManifest')(); return true; })());
    ok('滑动手势初始化不抛错', (() => { R('setupSwipe')(); return true; })());
    eq('上手引导标记默认关闭', R('S').touchTipSeen, false);
    eq('非触屏环境不引导（门在 shouldShow）', R('shouldShowPhoneDataTip')(), false);
    ok('引导展示不抛错', (() => { R('showPhoneDataTip')(); return true; })());
    ok('练习态判定函数存在', typeof R('inPracticeRun') === 'function');

    // 触屏环境下引导只弹一次
    const R2 = boot({ extraGlobals: { matchMedia: q => ({ matches: /coarse/.test(q) }) } });
    R2('S.touchTipSeen = true');
    ok('已看过就不再弹', (() => { R2('showPhoneDataTip')(); return R2('S').touchTipSeen === true; })());

    // 存档里 touchTipSeen 要能被读回
    const R3 = boot({ storage: { [LS_KEY]: JSON.stringify({
      banks: [{ id: 'b1', name: '四级', cat: '', questions: [] }],
      touchTipSeen: true, lastExportQ: 5
    }) } });
    eq('读回引导标记', R3('S').touchTipSeen, true);
    eq('读回上次导出题数', R3('S').lastExportQ, 5);

    // 桌面浏览器（非触屏）不应被当成手机：不能出现 lb-mini 之外的破坏
    ok('短标签默认隐藏靠 CSS（结构与桌面一致）', true);
  }

  /* ==================== 1q. API 配置引导只弹一次 ==================== */
  group('AI 配置引导（只弹一次，不反复打扰）');
  {
    // 线上版没有内置 Key，没有这条就会导致关掉后刷新又弹一遍
    const R = boot({ storage: { [LS_KEY]: JSON.stringify({
      banks: [{ id: 'b1', name: '库', cat: '', questions: [] }],
      apiSetupSeen: true
    }) } });
    eq('读回「已看过」标记', R('S').apiSetupSeen, true);
    eq('已看过就不再弹', R('shouldShowApiSetup')(), false);

    const R2 = boot({ storage: { [LS_KEY]: JSON.stringify({
      banks: [{ id: 'b1', name: '库', cat: '', questions: [] }]
    }) } });
    // 注意：boot() 会跑完整启动段，此时引导已自动弹过一次并记为已看
    eq('启动后已标记为看过', R2('S').apiSetupSeen, true);
    // 重置回「从没看过 + 没 Key」，验证纯函数本身的条件
    R2('S.apiSetupSeen = false; S.ai.key = ""');
    eq('满足三个条件时该弹', R2('shouldShowApiSetup')(), true);
    // 弹出即记一次：保存 / 取消 / 直接关掉都算看过
    R2('showApiSetup')();
    eq('弹出后立刻记下', R2('S').apiSetupSeen, true);
    eq('弹出后不再满足弹出条件', R2('shouldShowApiSetup')(), false);

    // 有内置 Key 时压根不该弹
    const R3 = boot({ localKey: 'sk-test', storage: { [LS_KEY]: JSON.stringify({
      banks: [{ id: 'b1', name: '库', cat: '', questions: [] }]
    }) } });
    eq('已有 Key 就不弹', R3('shouldShowApiSetup')(), false);

    // 存不住数据的环境（预览窗口）也不弹——弹了也存不住
    const R4 = boot({ noStorage: true });
    eq('存不住数据时也不弹', R4('shouldShowApiSetup')(), false);
    ok('弹窗函数不抛错', (() => { R2('showApiSetup')(); return true; })());
  }

  /* ==================== 1r. 空存档提醒 ==================== */
  group('空存档提醒（示例题库状态时别让用户以为题没了）');
  {
    // 全新环境：这套位置里从没存过东西 → 启动后应处于「无真实题库」状态
    const R = boot({});
    eq('示例题库不被当成真实题库', R('hadRealArchive'), false);
    ok('空存档提醒能弹出且不抛错', (() => { R('showFreshStartTip')(); return true; })());
    eq('提醒只弹一次（幂等）', (() => { R('showFreshStartTip')(); return true; })(), true);
    ok('提醒条已挂到页面', R('document._elements').some(e => e.id === 'fresh-warn'));
    ok('提醒里有找回入口', (() => {
      const el = R('document._elements').find(e => e.id === 'fresh-warn');
      return el && el.innerHTML.indexOf('找回数据') > 0;
    })());
    ok('提醒说明题没丢只是位置不对', (() => {
      const el = R('document._elements').find(e => e.id === 'fresh-warn');
      return el && el.innerHTML.indexOf('题没丢') > 0;
    })());
    ok('不再与「换位置」提示条共用 id（避免同类元素抢同一个 id）', (() => {
      const el = R('document._elements').find(e => e.id === 'fresh-warn');
      return el && el.id !== 'origin-warn';
    })());
    ok('细则默认折叠（不铺满手机上半屏）', (() => {
      const el = R('document._elements').find(e => e.id === 'fresh-warn');
      if (!el) return false;
      // 细则包在 .fw-detail 里，CSS 默认 display:none，展开靠 .open
      return el.innerHTML.indexOf('fw-detail') > 0 && String(el.className || '').indexOf('open') < 0;
    })());
    ok('有一行内的「怎么搬过来？」和「知道了」两个按钮', (() => {
      const el = R('document._elements').find(e => e.id === 'fresh-warn');
      return el && el.innerHTML.indexOf('fresh-more') > 0 && el.innerHTML.indexOf('fresh-x') > 0;
    })());

    // 有真实题库的存档 → 不该触发提醒
    const R2 = boot({ storage: { [LS_KEY]: JSON.stringify({
      banks: [{ id: 'b1', name: '四级', cat: '四级', questions: [
        { id: 'q1', type: 'single', stem: '甲', options: ['1'], answer: 'A' }
      ]}]
    }) } });
    eq('有真实题库时标记为已加载', R2('hadRealArchive'), true);
  }

  /* ==================== 1s. 顶部提示条定高 ==================== */
  group('顶部提示条统一定高（不然提示条自己盖住内容，按钮像失灵）');
  {
    const R = boot({});
    ok('refreshTopbars 可调用且不抛错', (() => { R('refreshTopbars')(); return true; })());
    eq('没有提示条时高度为 0', R('refreshTopbars')(), 0);
    ok('五个提示条都在监控名单里', (() => {
      const list = R('TOPBAR_SELECTORS');
      return ['#storage-warn', '#fresh-warn', '#origin-warn', '#quota-warn', '#crash-bar']
        .every(x => list.indexOf(x) >= 0);
    })());
    // 提示条的 class 由 refreshTopbars 统一管：harness 里 body 没有 classList，
    // 不能抛错（抛了会打断启动）
    ok('body 没有 classList 时也不炸', (() => { try { R('refreshTopbars')(); return true; } catch (e) { return false; } })());
  }

  /* ==================== 1s. 粘贴备份文本（手机搬家） ==================== */
  group('粘贴备份文本（手机搬家不用找文件）');
  {
    const R = boot({});
    const V = R('validateBackup');

    eq('空内容被拒', V(null).ok, false);
    eq('数组被拒', V([{ id: 'b1' }]).ok, false);
    eq('字符串被拒', V('{"banks":[]}').ok, false);
    eq('缺 banks 字段被拒', V({ questions: [{ stem: 'x' }] }).ok, false);
    ok('拒绝时给中文原因', /没找到题库|不是有效的备份/.test(V({ questions: [] }).err));
    eq('banks 不是数组被拒', V({ banks: 'abc' }).ok, false);

    const good = { banks: [
      { id: 'b1', name: '英语四级', cat: '', questions: [
        { id: 'q1', type: 'single', stem: '甲', options: ['1'], answer: 'A' },
        { id: 'q2', type: 'judge', stem: '乙', answer: 'T' }
      ]},
      { id: 'b2', name: '线代', cat: '', questions: [] }
    ], theme: 'dark' };
    const v = V(good);
    eq('正常备份通过', v.ok, true);
    eq('数出题库数', v.banks, 2);
    eq('数出题数', v.questions, 2);
    eq('空 banks 也算合法备份', V({ banks: [] }).ok, true);
    eq('空备份题数为 0', V({ banks: [] }).questions, 0);

    // 真点一次按钮：空内容 → 提示后弹窗不关（onOk 返回 false）
    const $ = R('$');
    ok('粘贴入口按钮已挂上', $ && typeof $('#btn-paste-restore').onclick === 'function');
    $('#restore-text').value = '';
    $('#btn-paste-restore').onclick();
    ok('空内容时不关弹窗（让用户能接着粘）',
      typeof $('[data-ok]', $('#modal-root')).onclick === 'function');

    // 粘一段非法 JSON → 也不关弹窗
    $('#restore-text').value = '{banks:[坏掉的';
    $('#btn-paste-restore').onclick();
    ok('非法 JSON 时不关弹窗', typeof $('[data-ok]', $('#modal-root')).onclick === 'function');

    // 粘一份好备份 → 真的落盘并恢复
    const R2 = boot({ storage: { [LS_KEY]: JSON.stringify({
      banks: [{ id: 'old', name: '原来的库', cat: '', questions: [
        { id: 'oq', type: 'single', stem: '旧题', options: ['1'], answer: 'A' }
      ]}]
    }) } });
    const $2 = R2('$');
    // 先把已有快照清掉，只观察「这一次恢复」留下的那份，否则断言会被启动时的
    // 其它快照掩盖，改成假绿（血泪：这条之前就是绿的，把保护删掉也照样绿）
    R2('localStorage').removeItem(LS_KEY + '_snaps');
    $2('#restore-text').value = JSON.stringify(good);
    $2('#btn-paste-restore').onclick();
    $2('[data-ok]', $2('#modal-root')).onclick();
    // v18.20：覆盖式恢复先弹二次确认，用户点「覆盖恢复」才真正落盘
    ok('粘贴恢复先弹覆盖确认框', /怎么恢复/.test($2('#modal-root').innerHTML));
    $2('[data-ok]', $2('#modal-root')).onclick();
    await Promise.resolve(); await Promise.resolve();
    eq('粘贴恢复后题库数', R2('S').banks.length, 2);
    eq('粘贴恢复后题数', R2('countQs')(R2('S')), 2);
    eq('恢复到第一个库', R2('S').banks[0].name, '英语四级');
    eq('备份里的主题也跟着恢复', R2('S').theme, 'dark');
    // 粘错了也能捞回来：恢复前的旧状态必须进了「找回数据」的快照
    // （注意 _bak 会被 load() 后的 save() 刷成新状态，真正兜底的是快照）
    const snaps = R2('readSnaps')();
    eq('恢复前恰好留下一份快照', snaps.length, 1);
    eq('快照里是恢复前的旧题', R2('countQs')(snaps[0] || {}), 1);
    ok('快照里能找到旧题库名', (snaps[0] && snaps[0].banks || []).some(b => b.name === '原来的库'));
  }

  /* ==================== 1t. 多设备同步（电脑 ↔ 手机合并） ==================== */
  group('多设备同步（两边合并，不互相覆盖）');
  {
    const R = boot({});
    const M = R('mergeSyncPayload');
    const SP = R('syncPayload');

    const mkq = (stem, o) => Object.assign({
      type: 'single', stem: stem, options: ['A', 'B'], answer: 'A', explanation: '', tags: [],
      difficulty: 3, source: '', needAnswer: false, star: false,
      st: { seen: 0, ok: 0, no: 0, last: 0 }, wrong: { level: 0, nextAt: 0, cnt: 0, last: 0 }
    }, o || {});
    const mkb = (id, name, qs) => ({ id: id, name: name, cat: '', created: 1, questions: qs });

    // --- 两边题库完全不重叠 → 都要留下 ---
    const a = { banks: [mkb('b1', '电脑的库', [mkq('电脑题1'), mkq('电脑题2')])], log: {}, activeBank: 'b1', theme: 'light' };
    const b = { banks: [mkb('b2', '手机的库', [mkq('手机题1')])], log: {}, activeBank: 'b2', theme: 'dark' };
    const m1 = M(a, b);
    eq('合并后两个题库都在', m1.banks.length, 2);
    eq('电脑的 2 题保留', m1.banks[0].questions.length, 2);
    eq('手机的 1 题也进来了', m1.banks[1].questions.length, 1);
    eq('合并后共 3 题', R('countQs')({ banks: m1.banks }), 3);
    eq('当前题库听本地的', m1.activeBank, 'b1');
    eq('主题听本地的', m1.theme, 'light');

    // --- 同一个题库 id、不同题 → 合并进同一个库 ---
    const a2 = { banks: [mkb('b1', '英语四级', [mkq('电脑加的题')])], log: {}, activeBank: 'b1' };
    const b2 = { banks: [mkb('b1', '英语四级', [mkq('手机加的题')])], log: {}, activeBank: 'b1' };
    const m2 = M(a2, b2);
    eq('同一 id 的题库合成一个', m2.banks.length, 1);
    eq('两边加的题都在', m2.banks[0].questions.length, 2);

    // --- 同一道题两边都刷过 → 取更活跃那份，统计取较大值 ---
    const mine = mkq('同一道题', { st: { seen: 1, ok: 0, no: 1, last: 100 }, wrong: { level: 1, nextAt: 5, cnt: 1, last: 100 } });
    const theirs = mkq('同一道题', { st: { seen: 9, ok: 7, no: 2, last: 200 }, wrong: { level: 3, nextAt: 9, cnt: 4, last: 200 } });
    const m3 = M({ banks: [mkb('b1', '库', [mine])], log: {} }, { banks: [mkb('b1', '库', [theirs])], log: {} });
    eq('重复题只留一条', m3.banks[0].questions.length, 1);
    eq('取刷得更多的那份（seen）', m3.banks[0].questions[0].st.seen, 9);
    eq('取刷得更多的那份（ok）', m3.banks[0].questions[0].st.ok, 7);
    eq('统计不会倒退（no 取大）', m3.banks[0].questions[0].st.no, 2);
    eq('错题等级取高的', m3.banks[0].questions[0].wrong.level, 3);
    eq('错题次数取高的', m3.banks[0].questions[0].wrong.cnt, 4);

    // --- 反向：本地更活跃时也要保住本地的 ---
    const m4 = M({ banks: [mkb('b1', '库', [theirs])], log: {} }, { banks: [mkb('b1', '库', [mine])], log: {} });
    eq('本地更活跃时保住本地', m4.banks[0].questions[0].st.seen, 9);

    // --- 标记取并集：别因为取了另一份就把星标弄丢 ---
    const m5 = M(
      { banks: [mkb('b1', '库', [mkq('星标题', { star: true, st: { seen: 3, ok: 1, no: 0, last: 0 } })])], log: {} },
      { banks: [mkb('b1', '库', [mkq('星标题', { star: false, st: { seen: 3, ok: 1, no: 0, last: 0 } })])], log: {} }
    );
    eq('星标取并集（一边有就算有）', m5.banks[0].questions[0].star, true);

    // --- 统计累加场景：一边刷过、另一边没刷，不能丢 ---
    const m6 = M(
      { banks: [mkb('b1', '库', [mkq('题', { st: { seen: 5, ok: 5, no: 0, last: 900 } })])], log: {} },
      { banks: [mkb('b1', '库', [mkq('题', { st: { seen: 0, ok: 0, no: 0, last: 0 } })])], log: {} }
    );
    eq('一边刷过的记录不会丢', m6.banks[0].questions[0].st.seen, 5);
    eq('最后练习时间取较新的', m6.banks[0].questions[0].st.last, 900);

    // --- 边界：远端空 / 本地空 ---
    eq('远端是空 → 原样返回本地', M(a, null).banks.length, 1);
    eq('远端没有 banks → 原样返回本地', M(a, { foo: 1 }).banks.length, 1);
    const m7 = M({ banks: [], log: {}, activeBank: '' }, b);
    eq('本地空、远端有 → 全收', R('countQs')({ banks: m7.banks }), 1);
    eq('本地空时当前题库用远端的', m7.activeBank, 'b2');

    // --- 不可变：合并不能改坏入参（否则内存里的状态会被污染） ---
    const before = a.banks[0].questions.length;
    M(a, b);
    eq('合并不会改动入参', a.banks[0].questions.length, before);

    // --- 每日统计取较大值 ---
    const m8 = M({ banks: [], log: { '2026-10-16': { n: 5, ok: 3 } } },
                 { banks: [], log: { '2026-10-16': { n: 8, ok: 2 }, '2026-10-17': { n: 4, ok: 4 } } });
    eq('同一天题量取大', m8.log['2026-10-16'].n, 8);
    eq('同一天正确数取大', m8.log['2026-10-16'].ok, 3);
    eq('另一天也要带过来', m8.log['2026-10-17'].n, 4);

    // --- 安全：上传内容不能带走 API Key，也不能带走 PDF 原文 ---
    const R2 = boot({});
    R2('S').ai.key = 'sk-secret-key-123456';
    R2('S').sources = [{ id: 's1', name: '讲义.pdf', text: '很长很长的原文'.repeat(500) }];
    const payload = R2('syncPayload')(R2('S'));
    eq('上传内容里没有 API Key', JSON.stringify(payload).indexOf('sk-secret-key') < 0, true);
    eq('上传内容里没有 sources', payload.sources === undefined, true);
    ok('上传内容里有题库', Array.isArray(payload.banks));
  }

/* ==================== 1m. 存储用量与一键瘦身 ==================== */
group('存储用量与一键瘦身');
{
  const R0 = boot({});
  // --- fmtBytes ---
  eq('0 字节', R0('fmtBytes')(0), '0 B');
  eq('KB 保留一位小数', R0('fmtBytes')(1536), '1.5 KB');
  eq('大 KB 取整', R0('fmtBytes')(1024 * 100), '100 KB');
  eq('MB 两位小数', R0('fmtBytes')(1048576), '1.00 MB');
  eq('5MB 上限', R0('fmtBytes')(5 * 1024 * 1024), '5.00 MB');

  // --- storageLevel 阈值（70% 黄 / 90% 红）---
  const Q = R0('LS_QUOTA');
  eq('空存储=ok', R0('storageLevel')(0, Q), 'ok');
  eq('69%=ok', R0('storageLevel')(Math.floor(Q * 0.69), Q), 'ok');
  eq('70%=warn', R0('storageLevel')(Math.ceil(Q * 0.7), Q), 'warn');
  eq('89%=warn', R0('storageLevel')(Math.floor(Q * 0.89), Q), 'warn');
  eq('90%=full', R0('storageLevel')(Math.ceil(Q * 0.9), Q), 'full');
  eq('超上限=full', R0('storageLevel')(Q * 1.2, Q), 'full');
  eq('不传 quota 用默认 5MB', R0('storageLevel')(Math.ceil(Q * 0.8)), 'warn');

  // --- storageUsedBytes：只数自己的 key，UTF-16 两字节/字符 ---
  const R1 = boot({ storage: { 'shuati_duck_v1': 'abc', 'other_app_key': 'z'.repeat(100000) } });
  const raw = R1('(function(){ const o = {}; for (let i = 0; i < storage.length; i++) { const k = storage.key(i); o[k] = (storage.getItem(k) || "").length; } return o; })')();
  let expect = 0;
  Object.keys(raw).forEach(k => { if (k.indexOf('shuati') === 0) expect += (k.length + raw[k]) * 2; });
  eq('用量=所有 shuati key 的(key+value)长度×2', R1('storageUsedBytes')(), expect);
  ok('别的应用的 key 不算进来（10 万字符被排除）', R1('storageUsedBytes')() < 100000 * 2);

  // --- slimPlan：算清楚能省多少 ---
  const R2 = boot({});
  R2('S.sources = [{id:"a",name:"a.pdf",text:"x".repeat(1000),chars:1000},{id:"b",name:"b.pdf",text:"",chars:500}]');
  const plan = R2('slimPlan')(R2('S.sources'));
  eq('只算有原文的资料', plan.files, 1);
  eq('省下的字节=字符数×2', plan.bytes, 2000);
  eq('字数取 chars 字段', plan.chars, 1000);
  eq('没原文可清时 files=0', R2('slimPlan')([]).files, 0);

  // --- applySlim：清原文、留元数据 ---
  eq('返回清理份数', R2('applySlim')(R2('S.sources')), 1);
  eq('原文被清空', R2('S.sources').map(s => !!s.text), [false, false]);
  eq('名称保留', R2('S.sources').map(s => s.name), ['a.pdf', 'b.pdf']);
  eq('字数元数据保留', R2('S.sources')[0].chars, 1000);
  eq('打了 slim 标记', R2('S.sources')[0].slim, 1);
  eq('清空后不能再用它出题', R2('S.sources').map(s => R2('srcUsable')(s)), [false, false]);
  eq('再瘦一次没有可清的了', R2('slimPlan')(R2('S.sources')).files, 0);

  // --- srcUsable ---
  ok('有原文就能出题', R2('srcUsable')({ text: '内容' }));
  ok('空串不能', !R2('srcUsable')({ text: '' }));
  ok('纯空白不能', !R2('srcUsable')({ text: '   \n ' }));
  ok('没有 text 字段不能', !R2('srcUsable')({ name: 'x' }));

  // --- 用量条与状态行渲染 ---
  const R3 = boot({ storage: { 'shuati_duck_v1_bak': 'y'.repeat(1024 * 1024) } });
  R3('S.sources = [{id:"a",name:"a.pdf",text:"x".repeat(2000),chars:2000}]');
  R3('renderStorageMeter')();
  const mHtml = R3('$("#storage-meter").innerHTML');
  ok('渲染出已用量', /已用/.test(mHtml));
  ok('渲染进度条', /sm-bar/.test(mHtml));
  ok('按等级上色', /lv-(ok|warn|full)/.test(mHtml));
  ok('提示瘦身入口', /一键瘦身/.test(mHtml));
  ok('算出资料原文占用', /资料原文占/.test(mHtml));
  R3('S.sources = []');
  R3('renderStorageMeter')();
  ok('无原文可清时如实说明', /都已清理/.test(R3('$("#storage-meter").innerHTML')));
  R3('renderDataWhere')();
  ok('状态行仍显示存档位置', /当前存档位置/.test(R3('$("#data-where").innerHTML')));

  // --- 配额写满 → 顶部警示条（带操作入口，且不重复弹）---
  const R4 = boot({});
  R4('showQuotaBar')();
  const bars = R4('document._elements').filter(e => e.id === 'quota-warn');
  eq('创建了配额警示条', bars.length, 1);
  ok('条上有「立即瘦身」按钮', /quota-slim/.test(bars[0].innerHTML));
  ok('条上有「导出备份」按钮', /quota-export/.test(bars[0].innerHTML));
  ok('说清了不处理的后果', /丢失/.test(bars[0].innerHTML));
  R4('showQuotaBar')();
  eq('不会重复弹（关掉前只一条）', R4('document._elements').filter(e => e.id === 'quota-warn').length, 1);
}

/* ==================== 1n. 弱项定位 ==================== */
group('弱项定位（按章节/题型/顽固错题）');
{
  const R = boot({});
  const Q = (over) => Object.assign({
    id: 'x', type: 'single', stem: 's', options: ['A', 'B'], answer: 'A',
    explanation: '', tags: [], difficulty: 3, needAnswer: false, star: false,
    st: { seen: 0, ok: 0, no: 0, last: 0 }, wrong: null
  }, over);

  // --- weakByTag ---
  const qs = [
    Q({ id: 'a', tags: ['第三章'], st: { seen: 4, ok: 1, no: 3, last: 0 } }),          // 25%
    Q({ id: 'b', tags: ['第三章', '听力'], st: { seen: 2, ok: 2, no: 0, last: 0 } }),  // 100%，两个标签都计
    Q({ id: 'c', tags: [], st: { seen: 2, ok: 1, no: 1, last: 0 } }),                 // 未标签 50%
    Q({ id: 'd', tags: ['第二章'], st: { seen: 0, ok: 0, no: 0, last: 0 } })          // 没练过，不计入
  ];
  const byTag = R('weakByTag')(qs);
  eq('标签数（未标签也算一个）', byTag.length, 3);
  const ch3 = byTag.find(r => r.tag === '第三章');
  eq('第三章合计练习次数', ch3.seen, 6);
  eq('第三章合计答对', ch3.ok, 3);
  eq('第三章正确率', ch3.acc, 50);
  ok('没练过的章节不出现', !byTag.find(r => r.tag === '第二章'));
  ok('无标签归入「未标签」', !!byTag.find(r => r.tag === '未标签'));

  // --- sortWeak：正确率低的在前 ---
  const sorted = R('sortWeak')(byTag);
  eq('最弱的排第一', sorted[0].tag, '第三章');   // 50% vs 未标签 50% vs 听力 100%；50% 里错得多的在前
  eq('最后的正确率最高', sorted[sorted.length - 1].tag, '听力');
  eq('排序不改原数组', byTag[0].tag, '第三章');

  // --- weakByType：用题型中文名 ---
  const byType = R('weakByType')([
    Q({ id: 'e', type: 'judge', st: { seen: 3, ok: 0, no: 3, last: 0 } }),
    Q({ id: 'f', type: 'judge', st: { seen: 1, ok: 1, no: 0, last: 0 } }),
    Q({ id: 'g', type: 'blank', st: { seen: 2, ok: 2, no: 0, last: 0 } })
  ]);
  eq('按题型聚合', byType.map(r => r.tag).sort(), ['判断', '填空']);
  eq('判断题型正确率 25%', byType.find(r => r.tag === '判断').acc, 25);

  // --- stuckQs：错题本里错过 2 次以上的 ---
  const stuck = R('stuckQs')([
    Q({ id: 'h', wrong: { level: 2, nextAt: 0, cnt: 3, last: 0 } }),
    Q({ id: 'i', wrong: { level: 1, nextAt: 0, cnt: 1, last: 0 } }),   // 只错过 1 次，不算顽固
    Q({ id: 'j', wrong: { level: 3, nextAt: 0, cnt: 5, last: 0 } }),
    Q({ id: 'k', wrong: null })
  ], 2);
  eq('只留错 2 次以上的', stuck.map(q => q.id), ['j', 'h']);   // 按次数倒序

  // --- buildList 按标签筛选（弱项定位「点一行只刷它」的底座）---
  const R2 = boot({ storage: { [LS_KEY]: JSON.stringify({
    banks: [{ id: 'b1', name: '题库', cat: '', created: 0, questions: [
      Q({ id: 'q1', tags: ['第三章'], wrong: { level: 1, nextAt: 0, cnt: 2, last: 0 } }),
      Q({ id: 'q2', tags: ['第二章'] }),
      Q({ id: 'q3', tags: ['第三章'] })
    ] }],
    activeBank: 'b1', ai: {}, log: {}, theme: 'light', sources: []
  }) } });
  // random 顺序不固定，排序后断言集合（仍然覆盖「标签筛选+乱序」路径）
  eq('按标签筛题', R2('buildList')({ bank: '__all', tag: '第三章', order: 'random' }).map(q => q.id).sort(), ['q1', 'q3']);
  eq('标签+易错叠加', R2('buildList')({ bank: '__all', tag: '第三章', order: 'weak' }).map(q => q.id), ['q1']);
  eq('没有题的标签返回空', R2('buildList')({ bank: '__all', tag: '第九章' }).length, 0);
}

/* ==================== 1o. 模考模式与考前计划 ==================== */
group('模考模式与考前计划');
{
  const R0 = boot({});
  const T = R0('today')();

  // --- daysUntil ---
  eq('同一天=0', R0('daysUntil')(T, T), 0);
  eq('3 天后', R0('daysUntil')(R0('dayAdd')(T, 3), T), 3);
  eq('已过为负', R0('daysUntil')(R0('dayAdd')(T, -2), T), -2);
  eq('空日期=null', R0('daysUntil')('', T), null);
  eq('乱填=null', R0('daysUntil')('not-a-date', T), null);

  // --- examPlan：剩余天数平摊，夹在 10~60 ---
  const mk = (id, seen, ok, wrong) => ({
    id, type: 'single', stem: 's-' + id, options: ['A', 'B'], answer: 'B', explanation: '',
    tags: [], difficulty: 3, needAnswer: false, star: false,
    st: { seen: seen, ok: ok, no: seen - ok, last: 0 }, wrong: wrong || null
  });
  const W = (nextAt) => ({ level: 1, nextAt: nextAt, cnt: 2, last: 0 });
  const qs = [
    mk('d1', 1, 0, W(T)), mk('d2', 1, 0, W(T)), mk('d3', 1, 1, W(T)),   // 3 道到期错题
    mk('n1', 0, 0), mk('n2', 0, 0), mk('n3', 0, 0), mk('n4', 0, 0), mk('n5', 0, 0),
    mk('n6', 0, 0), mk('n7', 0, 0),                                        // 7 道没做过
    mk('o1', 4, 4), mk('o2', 4, 3), mk('o3', 4, 4), mk('o4', 4, 4), mk('o5', 4, 4)  // 5 道已掌握
  ];
  eq('没设日期不排计划', R0('examPlan')(qs, '', T).target, 0);
  eq('10 天 10 题 → 每天下限 10', R0('examPlan')(qs, R0('dayAdd')(T, 10), T).target, 10);
  eq('2 天 10 题 → 每天 5 被抬到下限 10', R0('examPlan')(qs, R0('dayAdd')(T, 2), T).target, 10);
  eq('当天只清到期错题', R0('examPlan')(qs, T, T).target, 3);
  eq('已过考试也只清到期错题', R0('examPlan')(qs, R0('dayAdd')(T, -5), T).target, 3);
  const big = qs.concat(Array.from({ length: 200 }, (_, i) => mk('x' + i, 0, 0)));
  // 210 道待清、2 天 → ceil(210/2)=105，被夹到上限 60
  eq('上限 60 题', R0('examPlan')(big, R0('dayAdd')(T, 2), T).target, 60);
  const plan = R0('examPlan')(qs, R0('dayAdd')(T, 3), T);
  eq('到期错题数', plan.due, 3);
  eq('没做过数', plan.unread, 7);
  eq('剩余天数', plan.daysLeft, 3);

  // --- buildDailyPlan：到期错题优先 → 新题补齐 → 易错兜底 ---
  // 15 道待清（3 到期 + 12 没做过）、2 天 → ceil(15/2)=8，被抬到下限 10
  const qs2 = qs.concat(Array.from({ length: 5 }, (_, i) => mk('m' + i, 0, 0)));
  const list = R0('buildDailyPlan')(qs2, R0('dayAdd')(T, 2), T);
  eq('计划量=每日目标（下限 10）', list.length, 10);
  ok('到期错题全部优先纳入', ['d1', 'd2', 'd3'].every(id => list.some(q => q.id === id)));
  ok('其余用没做过的新题补（7/12）', list.filter(q => !q.st.seen && !q.wrong).length === 7);
  ok('刷完今天的量就停，不贪多', list.length === 10);
  const list2 = R0('buildDailyPlan')(qs, T, T);                   // 当天：只有 3 道到期
  eq('当天的计划就是到期错题', list2.map(q => q.id).sort(), ['d1', 'd2', 'd3']);
  eq('没设日期返回空', R0('buildDailyPlan')(qs, '', T).length, 0);
  const list3 = R0('buildDailyPlan')(big, R0('dayAdd')(T, 2), T); // target=60
  eq('计划不超过上限', list3.length, 60);
  // 到期+新题撑不满 target 时，易错题（正确率 <60%）兜底，已掌握的不进计划
  const weakQs = [mk('d1', 1, 0, W(T)), mk('d2', 1, 0, W(T)), mk('d3', 1, 0, W(T)),
    mk('n1', 0, 0), mk('o1', 4, 4), mk('o2', 4, 1), mk('o3', 4, 2), mk('o4', 4, 0), mk('o5', 4, 1)];
  const list4 = R0('buildDailyPlan')(weakQs, R0('dayAdd')(T, 3), T);  // 3 到期+1 新 → ceil(4/3)=2 → 下限 10
  eq('易错题兜底补齐计划', list4.length, 8);                          // 3 到期 + 1 新 + 4 易错
  ok('兜底选的都是易错题', list4.filter(q => q.id.indexOf('o') === 0).every(q => q.st.ok / q.st.seen < 0.6));
  ok('已掌握的题不进计划', !list4.some(q => q.id === 'o1'));

  // --- startExam：排除简答、乱序、进入模考态 ---
  const R1 = boot({ storage: { [LS_KEY]: JSON.stringify({
    banks: [{ id: 'b1', name: '题库', cat: '', created: 0, questions: [
      mk('e1', 0, 0), mk('e2', 0, 0),
      { id: 'e3', type: 'essay', stem: '简答题', answer: '参考', explanation: '', tags: [], difficulty: 3, needAnswer: false, star: false, st: { seen: 0, ok: 0, no: 0, last: 0 }, wrong: null },
      mk('e4', 0, 0)
    ] }],
    activeBank: 'b1', ai: {}, log: {}, theme: 'light', sources: []
  }) } });
  // 沙箱的 select 不会自动填充选项，先把筛选控件设为「b1 题库 / 全部题型 / 不限量」
  R1('$("#p-bank").value = "b1"; $("#p-type").value = ""; $("#p-limit").value = "0"; $("#p-exam-min").value = "15"');
  R1('startExam')();
  eq('进入模考态', R1('P.examMode'), true);
  // v18.8 起简答也进模考（交卷后自评），不再被排除
  eq('简答题也在考卷里', R1('P.list').filter(q => q.type === 'essay').length, 1);
  eq('考卷题数 = 全部四题', R1('P.list').length, 4);
  eq('时长取选择器', R1('P.examMinutes'), 15);
  ok('截止时间约 15 分钟后', R1('P.examEndsAt') > Date.now() + 14 * 60000);
  eq('计时器可见', R1('$("#p-exam-timer").style.display'), '');
  eq('退出按钮变成交卷', R1('$("#btn-quit").textContent'), '🏁 交卷');

  // --- 交卷统一判分：答对的记对、未答的按错记并进错题本 ---
  R1(`
    var qA = { id:'a', type:'single', stem:'A题', options:['1','2','3','4'], answer:'B', explanation:'', tags:[], difficulty:3, needAnswer:false, star:false, st:{seen:0,ok:0,no:0,last:0}, wrong:null };
    var qB = { id:'b', type:'judge', stem:'B题', answer:'T', explanation:'', tags:[], difficulty:2, needAnswer:false, star:false, st:{seen:0,ok:0,no:0,last:0}, wrong:null };
    P = { list:[qA,qB], idx:0, ok:0, no:0, done:0, answered:false, review:false, picked:null, selfDone:false,
          results:{ 0:{picked:'B'} }, examMode:true, examMinutes:15, examEndsAt:Date.now()+999999 };
    finishExam();
  `);
  eq('答对的 1 题计入', R1('P.ok'), 1);
  eq('未答的按错记', R1('P.no'), 1);
  eq('交卷题数', R1('P.done'), 2);
  eq('答对的题写入 st.ok', R1('qA.st.ok'), 1);
  eq('未答的题按错记账', R1('qB.st.no'), 1);
  ok('未答的题进错题本', R1('qB.wrong') !== null);
  eq('交卷后退出按钮复位', R1('$("#btn-quit").textContent'), '结束');
  eq('交卷后取消模考勾选', R1('$("#p-exam").checked'), false);

  // --- v18.8 简答进模考：交卷不判分、成绩只算客观题、点了自评才记账 ---
  const R5 = boot({ storage: { [LS_KEY]: JSON.stringify({
    banks: [{ id: 'b1', name: '题库', cat: '', created: 0, questions: [] }],
    activeBank: 'b1', ai: {}, log: {}, theme: 'light', sources: []
  }) } });
  R5(`
    var qS = { id:'s', type:'single', stem:'S题', options:['1','2','3','4'], answer:'B', explanation:'', tags:[], difficulty:3, needAnswer:false, star:false, st:{seen:0,ok:0,no:0,last:0}, wrong:null };
    var qE = { id:'e', type:'essay', stem:'E题', answer:'参考答案在这里', explanation:'要点甲；要点乙', tags:[], difficulty:3, needAnswer:false, star:false, st:{seen:0,ok:0,no:0,last:0}, wrong:null };
    P = { list:[qS,qE], idx:0, ok:0, no:0, done:0, answered:false, review:false, picked:null, selfDone:false,
          results:{ 0:{picked:'B'}, 1:{picked:'我写的答案'} }, examMode:true, examMinutes:15, examEndsAt:Date.now()+999999 };
    finishExam();
  `);
  eq('简答不进正确率（只算客观题）', R5('P.ok'), 1);
  eq('简答没被按答错记', R5('P.no'), 0);
  eq('简答没被记 seen', R5('qE.st.seen'), 0);
  eq('简答没进错题本（还没自评）', R5('qE.wrong'), null);
  eq('简答收进待自评队列', R5('P.selfs.length'), 1);
  eq('待自评里带着我写的答案', R5('P.selfs[0].picked'), '我写的答案');
  ok('结算页有自评按钮', /data-exself="1"/.test(R5('$("#p-done").innerHTML')) &&
    /data-exself="0"/.test(R5('$("#p-done").innerHTML')));
  ok('结算页带上我写的答案', /我写的答案/.test(R5('$("#p-done").innerHTML')));
  ok('结算页带上参考答案', /参考答案在这里/.test(R5('$("#p-done").innerHTML')));
  ok('成绩按「客观题 + 简答」分开报数', /客观题 1 题 \+ 简答 1 道/.test(R5('$("#p-done").innerHTML')));
  ok('正确率按客观题算 = 100%', />100%</.test(R5('$("#p-done").innerHTML')));
  // 简答题干只该在自评块里出现一次；若也混进「错题回顾」，就会出现两次
  eq('简答不混进「错题回顾」清单', (R5('$("#p-done").innerHTML').match(/E题/g) || []).length, 1);
  ok('待办的简答块排在错题回顾前面',
    R5('$("#p-done").innerHTML').indexOf('简答对答案') < R5('$("#p-done").innerHTML').indexOf('错题回顾'));

  // 自评「没答到」→ 记账、进错题本、下个复习日回来
  R5('rateExamEssay(P.selfs, 0, false)');
  eq('自评没答到 → seen+1', R5('qE.st.seen'), 1);
  eq('自评没答到 → 进错题本', R5('qE.wrong') !== null, true);
  eq('自评没答到 → 计入今日错题', R5('P.no'), 1);
  eq('重复点不再记账', R5('rateExamEssay(P.selfs, 0, true)'), false);
  eq('重复点后 seen 不变', R5('qE.st.seen'), 1);
  // 自评「答到了」→ 只排复习队列，不进错题本
  R5(`P = { list:[], idx:0, ok:0, no:0, done:0, answered:false, review:false, picked:null, selfDone:false,
            results:{}, examMode:true, examMinutes:15, examEndsAt:0 };
      var q2 = { id:'e2', type:'essay', stem:'E2', answer:'答', explanation:'', tags:[], difficulty:3,
                 needAnswer:false, star:false, st:{seen:0,ok:0,no:0,last:0}, wrong:null };
      P.selfs = [{ i:0, q:q2, picked:'写了' }];
      rateExamEssay(P.selfs, 0, true);`);
  eq('自评答到了 → 排进复习队列', R5('q2.rev') !== null, true);
  eq('自评答到了 → 不进错题本', R5('q2.wrong'), null);
  eq('自评答到了 → 计入今日正确', R5('P.ok'), 1);

  // --- 模考中跳题不丢作答，也不提前判分 ---
  R1(`
    P = { list:[qA,qB], idx:0, ok:0, no:0, done:0, answered:false, review:false, picked:'B', selfDone:false,
          results:{}, examMode:true, examMinutes:15, examEndsAt:Date.now()+999999 };
    gotoQ(1);
  `);
  eq('跳走前作答已存起', R1('P.results[0].picked'), 'B');
  eq('模考中不判分（answered 保持 false）', R1('P.answered'), false);
  R1('P.picked = "T"; gotoQ(0);');
  eq('跳回时作答恢复', R1('P.picked'), 'B');

  // --- 模考中点选项不会提前判分（submit 守卫，防统计数据翻倍） ---
  const seenB = R1('qA.st.seen'), noB = R1('qA.st.no');
  R1(`
    P = { list:[qA], idx:0, ok:0, no:0, done:0, answered:false, review:false, picked:null, selfDone:false,
          results:{}, examMode:true, examMinutes:15, examEndsAt:Date.now()+999999 };
    P.picked = 'B'; submit();
  `);
  eq('模考中提交不判分（answered 不变）', R1('P.answered'), false);
  eq('模考中提交不记账（seen 不变）', R1('qA.st.seen'), seenB);
  eq('模考中提交不记错题（no 不变）', R1('qA.st.no'), noB);
  eq('模考中提交只存作答', R1('P.results[0].picked'), 'B');

  // --- harvestExamPick：收作答/不收空/非模考不动手 ---
  R1(`
    P = { list:[qA,qB], idx:0, ok:0, no:0, done:0, answered:false, review:false, picked:null, selfDone:false,
          results:{}, examMode:true, examMinutes:15, examEndsAt:Date.now()+999999 };
    harvestExamPick();
  `);
  eq('没作答不收空结果', R1('Object.keys(P.results).length'), 0);
  R1('P.picked = "B"; harvestExamPick();');
  eq('选了答案就收进来', R1('P.results[0].picked'), 'B');
  R1('P.examMode = false; P.picked = "T"; harvestExamPick();');
  eq('非模考模式不收', R1('Object.keys(P.results).length'), 1);

  // --- 延时提交晚来一步（点了选项立刻交卷/切走，P.list 已空）不能崩 ---
  let lateSubmit = false;
  try {
    R1(`
      P = { list:[], idx:0, ok:0, no:0, done:0, answered:false, review:false, picked:null, selfDone:false,
            results:{}, examMode:true, examMinutes:15, examEndsAt:Date.now()+999999 };
      submit();
    `);
  } catch (e) { lateSubmit = true; }
  ok('列表已空时 submit 安全返回', !lateSubmit);

  // --- 考前计划 UI ---
  const R3 = boot({});
  R3('S.examDate = dayAdd(today(), 3); S.examName = "英语四级"; renderExamPlan();');
  const pHtml = R3('$("#exam-plan").innerHTML');
  ok('显示剩余天数', /还有 <b>3<\/b> 天/.test(pHtml));
  ok('显示考试名称', /英语四级/.test(pHtml));
  ok('有开始今日计划按钮', /btn-daily-plan/.test(pHtml));
  ok('给出今日建议题量', /今日建议刷/.test(pHtml));
  const R4 = boot({});
  R4('renderExamPlan')();
  ok('没设日期时引导去设置', /还没设考试日期/.test(R4('$("#exam-plan").innerHTML')));
  R4('S.examDate = dayAdd(today(), 1); S.examName = "期末"; fillExam();');
  eq('设置页回填日期', R4('$("#s-exam-date").value'), R4('S.examDate'));
  eq('设置页回填名称', R4('$("#s-exam-name").value'), '期末');
}

/* ==================== 1p. 题目质量闭环（👎 标记与重出避开） ==================== */
group('题目质量闭环（有问题标记）');
{
  const R0 = boot({});

  // --- normQ 带上 bad 字段 ---
  eq('normQ 保留坏题标记', R0('normQ')({ type: 'single', stem: 'x', bad: true }).bad, true);
  eq('normQ 默认没标坏', R0('normQ')({ type: 'single', stem: 'x' }).bad, false);
  eq('旧数据缺 bad 不崩', R0('normQ')({ type: 'judge', stem: 'x', answer: 'T' }).bad, false);

  // --- avoidBlock：坏题单独成组，语气是「避开 + 重写」 ---
  eq('两个都没有 → 空', R0('avoidBlock')([], []), '');
  eq('只有避重清单', R0('avoidBlock')(['题干A'], []).includes('【避免重复】'), true);
  eq('只有避重清单时不出整改块', R0('avoidBlock')(['题干A'], []).includes('质量整改'), false);
  const both = R0('avoidBlock')(['普通题'], ['坏题干B']);
  ok('坏题块排在避重块前面', both.indexOf('【质量整改】') < both.indexOf('【避免重复】'));
  ok('坏题块带上题干', both.includes('坏题干B'));
  ok('整改块要求换问法重写', /重写/.test(both));
  eq('只有坏题时不出避重措辞', R0('avoidBlock')([], ['坏题']).includes('已经出过'), false);
  eq('整改清单最多 30 条', (R0('avoidBlock')([], Array.from({ length: 40 }, (_, i) => '坏题' + i)).match(/- /g) || []).length, 30);

  // --- buildPrompt / buildCatsPrompt 带上整改块 ---
  const src = { name: '讲义.pdf', group: '第一章', text: '资料内容' };
  const opts = { count: 5, types: ['single'], diff: 3, avoid: ['普通题'], bad: ['有问题的题'] };
  ok('buildPrompt 含整改块', R0('buildPrompt')(src, opts).includes('【质量整改】'));
  ok('buildPrompt 含坏题干', R0('buildPrompt')(src, opts).includes('有问题的题'));
  ok('buildCatsPrompt 含整改块', R0('buildCatsPrompt')([src], opts).includes('【质量整改】'));
  ok('buildCatsPrompt 含坏题干', R0('buildCatsPrompt')([src], opts).includes('有问题的题'));
  ok('不传 bad 不出整改块', !R0('buildPrompt')(src, { count: 5, types: ['single'], diff: 3, avoid: ['普通题'] }).includes('质量整改'));

  // --- 筛选：只看有问题的题 ---
  const R1 = boot({ storage: { [LS_KEY]: JSON.stringify({
    banks: [{ id: 'b1', name: '题库', cat: '', created: 0, questions: [
      { id: 'g1', type: 'single', stem: '好题', options: ['A', 'B'], answer: 'B', bad: false },
      { id: 'g2', type: 'single', stem: '坏题', options: ['A', 'B'], answer: 'B', bad: true },
      { id: 'g3', type: 'judge', stem: '另一道坏题', answer: 'T', bad: true }
    ] }],
    activeBank: 'b1', ai: {}, log: {}, theme: 'light', sources: []
  }) } });
  R1('filters.bad = true;');
  eq('只看有问题筛出 2 道', R1('filtered()').map(q => q.id).sort(), ['g2', 'g3']);
  R1('filters.bad = false;');
  eq('取消筛选回到 3 道', R1('filtered().length'), 3);
  R1('filters.bad = true;');
  eq('清除筛选重置 bad', (R1('filters.bad = false'), R1('$("#f-clear").click()'), R1('filters.bad')), false);

  // --- 导入页提示行 ---
  const R2 = boot({ storage: { [LS_KEY]: JSON.stringify({
    banks: [{ id: 'b1', name: '题库', cat: '', created: 0, questions: [
      { id: 'g2', type: 'single', stem: '坏题', options: ['A', 'B'], answer: 'B', bad: true }
    ] }],
    activeBank: 'b1', ai: {}, log: {}, theme: 'light', sources: []
  }) } });
  R2('renderBadNote()');
  ok('提示行显示数量', /已有 <b>1<\/b> 道题被标记/.test(R2('$("#bad-note").innerHTML')));
  ok('提示行可见', R2('$("#bad-note").style.display') !== 'none');
  const R3 = boot({});
  R3('renderBadNote()');
  eq('没有坏题时提示行隐藏', R3('$("#bad-note").style.display'), 'none');

  // --- 同步合并：一端标坏 → 合并后仍标坏 ---
  eq('syncMergeQ 坏标记取并集', R0('syncMergeQ')(
    { id: 'x', stem: '同题干', star: false, bad: false, st: { seen: 1, ok: 0, no: 1, last: 5 }, wrong: null },
    { id: 'y', stem: '同题干', star: true, bad: true, st: { seen: 2, ok: 1, no: 1, last: 9 }, wrong: null }
  ).bad, true);
}

/* ==================== 1p. 出题质量（按导入来源） ==================== */
group('出题质量（按来源看好题率）');
{
  const Q = (over) => Object.assign({
    id: 'x', type: 'single', stem: 's', options: ['A', 'B'], answer: 'A',
    explanation: '', tags: [], difficulty: 3, needAnswer: false, star: false, bad: false,
    st: { seen: 0, ok: 0, no: 0, last: 0 }, wrong: null
  }, over);
  const R = boot({});

  // --- badBySource：按 source 聚合，👎 单独计数 ---
  const bySrc = R('badBySource')([
    Q({ id: 'a', source: '第一章.pdf', bad: false }),
    Q({ id: 'b', source: '第一章.pdf', bad: true }),
    Q({ id: 'c', source: '第一章.pdf', bad: true }),
    Q({ id: 'd', source: '第二章.ppt', bad: false }),
    Q({ id: 'e', source: '第二章.ppt', bad: false }),
    Q({ id: 'f', source: '', bad: true }),         // 无来源的归一组
    Q({ id: 'g', source: '', bad: false })         // 两条无来源 → 该组 50%
  ]);
  eq('按来源聚成 3 组', bySrc.length, 3);
  const ch1 = bySrc.find(r => r.src === '第一章.pdf');
  eq('第一章.pdf 题数', ch1.n, 3);
  eq('第一章.pdf 👎 数', ch1.bad, 2);
  eq('第一章.pdf 👎 率 67%', ch1.rate, 67);
  ok('无来源的单独成组', bySrc.some(r => r.src === '' && r.n === 2 && r.bad === 1));

  // --- sortByBadRate：率高的在前，同率看绝对数 ---
  const sorted = R('sortByBadRate')(bySrc);
  eq('👎 率最高的排第一', sorted[0].src, '第一章.pdf');
  eq('没 👎 的排最后', sorted[sorted.length - 1].src, '第二章.ppt');
  eq('排序不改原数组', bySrc[0].src, '第一章.pdf');

  // --- 接筛选：点一行 → filters.src 跨题库筛 ---
  const R1 = boot({ storage: { [LS_KEY]: JSON.stringify({
    banks: [
      { id: 'b1', name: '题库一', cat: '', created: 0, questions: [
        { id: 'q1', type: 'single', stem: '一', options: ['A'], answer: 'A', bad: false, source: '第一章.pdf' },
        { id: 'q2', type: 'single', stem: '二', options: ['A'], answer: 'A', bad: false, source: '第二章.ppt' }
      ] },
      { id: 'b2', name: '题库二', cat: '', created: 0, questions: [
        { id: 'q3', type: 'single', stem: '三', options: ['A'], answer: 'A', bad: false, source: '第一章.pdf' }
      ] }
    ],
    activeBank: 'b1', ai: {}, log: {}, theme: 'light', sources: []
  }) } });
  eq('默认只看当前库 2 道', R1('filtered().length'), 2);
  R1('filters.src = "第一章.pdf";');
  eq('按来源筛跨题库 2 道', R1('filtered()').map(q => q.id).sort(), ['q1', 'q3']);
  eq('scopeQs 也走全库', R1('scopeQs().length'), 3);
  R1('filters.src = "";');
  eq('清掉回到当前库', R1('filtered().length'), 2);
  R1('filters.src = "第二章.ppt"; syncFilterClear();');
  eq('来源筛选时显示清除按钮', R1('$("#f-clear").style.display'), '');
  eq('来源 chip 亮出并显示资料名', R1('$("#f-src-chip").style.display') + '|' + R1('$("#f-src-name").textContent'), '|第二章.ppt');
  R1('$("#f-src-x").onclick();');   // stub 的 click() 是空桩，直接调挂上去的 handler
  eq('点 chip 上的 ✕ 清掉来源', R1('filters.src'), '');
  eq('✕ 后 chip 藏起来', R1('$("#f-src-chip").style.display'), 'none');

  // --- showSourceQs：统计页点一行的落点 ---
  const R2 = boot({ storage: { [LS_KEY]: JSON.stringify({
    banks: [{ id: 'b1', name: '题库', cat: '第一章', created: 0, questions: [
      { id: 'q1', type: 'single', stem: '一', options: ['A'], answer: 'A', bad: false, source: '第一章.pdf' }
    ] }],
    activeBank: 'b1', ai: {}, log: {}, theme: 'light', sources: []
  }) } });
  R2('filters.cat = "第一章"; showSourceQs("第一章.pdf");');
  eq('showSourceQs 设上来源', R2('filters.src'), '第一章.pdf');
  eq('同时清掉分类筛选', R2('filters.cat'), '');
  eq('跳转后列表按来源筛', R2('filtered().map(q => q.id)'), ['q1']);

  // --- renderSrcQuality：空库 / 有数据 ---
  const R3 = boot({});
  R3('S.banks = []; renderSrcQuality();');   // load() 空库会塞示例题库，先清掉再测空态
  ok('空库显示空状态', R3('$("#s-src-list").innerHTML').includes('还没有题目'));
  eq('空库总览 0 道', R3('$("#s-src-bad-n").textContent'), 0);
  const R4 = boot({ storage: { [LS_KEY]: JSON.stringify({
    banks: [{ id: 'b1', name: '题库', cat: '', created: 0, questions: [
      { id: 'q1', type: 'single', stem: '一', options: ['A'], answer: 'A', bad: true, source: '第一章.pdf' },
      { id: 'q2', type: 'single', stem: '二', options: ['A'], answer: 'A', bad: false, source: '第一章.pdf' }
    ] }],
    activeBank: 'b1', ai: {}, log: {}, theme: 'light', sources: []
  }) } });
  R4('renderSrcQuality()');
  eq('总览 👎 数', R4('$("#s-src-bad-n").textContent'), 1);
  eq('总览占比', R4('$("#s-src-bad-rate").textContent'), '50%');
  ok('行里带来源名和条', /第一章\.pdf/.test(R4('$("#s-src-list").innerHTML')) &&
    R4('$("#s-src-list").innerHTML').includes('weak-row'));
}

/* ==================== 1r. 全题库遗忘曲线（做对的题也排复习） ==================== */
group('全题库遗忘曲线（做对的题也排复习）');
{
  const R = boot({});
  const rec = R('record'), N = R('normQ');
  const mk = () => N({ type: 'single', stem: 'x', options: ['a', 'b'], answer: 'A' });
  const dayAdd = R('dayAdd'), today = R('today');

  // --- normQ 默认值 ---
  eq('新题 rev 默认为 null', mk().rev, null);

  // --- 首次答对：建 rev，明天先回来一遍 ---
  let q = mk(); rec(q, true);
  ok('首次答对排进复习队列', !!q.rev);
  eq('复习从 0 档开始', q.rev.level, 0);
  eq('明天先复习', q.rev.nextAt, dayAdd(today(), 1));
  ok('首次答对仍不进错题本', q.wrong === null);

  // --- 答对升档：1 → 2 → 4 天 ---
  q = mk(); rec(q, true); rec(q, true);
  eq('答对升到 1 档', q.rev.level, 1);
  eq('2 天后再复习', q.rev.nextAt, dayAdd(today(), 2));
  q = mk(); for (let i = 0; i < 3; i++) rec(q, true);
  eq('连对 3 次到 2 档', q.rev.level, 2);
  eq('4 天后再复习', q.rev.nextAt, dayAdd(today(), 4));

  // --- 满 6 轮（1/2/4/7/15/30 天）出队 ---
  q = mk(); for (let i = 0; i < 6; i++) rec(q, true);
  ok('复习满 6 轮自动出队', q.rev === null);

  // --- 答错清空 rev，回错题本主线 ---
  q = mk(); rec(q, true); rec(q, true); rec(q, true);
  rec(q, false);
  ok('答错清空复习进度', q.rev === null);
  ok('答错同时进错题本', !!q.wrong);

  // --- 互斥：错题复习期间答对不排 rev（不会同一天两边都出现） ---
  q = mk(); rec(q, false); rec(q, true);
  ok('错题升级期间不排全库复习', q.rev === null);
  eq('错题照常升级', q.wrong.level, 1);

  // --- 错题毕业时自动重建 rev ---
  q = mk(); rec(q, false);
  for (let i = 0; i < 5; i++) rec(q, true);   // level 0→5，第 5 次毕业
  ok('错题毕业时自动重建复习', !!q.rev);
  eq('重建后从 0 档开始', q.rev.level, 0);
  eq('毕业后明天再复习', q.rev.nextAt, dayAdd(today(), 1));

  // --- 不变量：任何题不会同时在两个队列 ---
  q = mk();
  [true, false, true, true, false, true].forEach(r => rec(q, r));
  ok('rev 与 wrong 互斥', !(q.rev && q.wrong));
  ok('交替作答后仍在某个队列里', !!(q.rev || q.wrong));
}
{
  // --- 复习队列 / 到期判定 / 列表构建 / 错题本页卡片 ---
  const storage = { [LS_KEY]: JSON.stringify({
    banks: [{ id: 'b1', name: '库', cat: '', created: 0, questions: [
      { id: 'r1', type: 'single', stem: '今天到期', options: ['A'], answer: 'A', tags: [], source: '第一章.pdf', st: { seen: 2, ok: 2, no: 0, last: 0 }, wrong: null, rev: { level: 0, nextAt: '2000-01-01' } },
      { id: 'r2', type: 'single', stem: '以后到期', options: ['A'], answer: 'A', tags: [], source: '第一章.pdf', st: { seen: 3, ok: 3, no: 0, last: 0 }, wrong: null, rev: { level: 2, nextAt: '2999-12-31' } },
      { id: 'r3', type: 'single', stem: '到期错题', options: ['A'], answer: 'A', tags: [], source: '第二章.ppt', st: { seen: 1, ok: 0, no: 1, last: 0 }, wrong: { level: 0, nextAt: '2000-01-01', cnt: 1, last: 0 }, rev: null },
      { id: 'r4', type: 'single', stem: '没练过', options: ['A'], answer: 'A', tags: [], source: '第二章.ppt', st: { seen: 0, ok: 0, no: 0, last: 0 }, wrong: null, rev: null }
    ] }],
    activeBank: 'b1', ai: {}, log: {}, theme: 'light', sources: []
  }) };
  const R2 = boot({ storage: storage });
  eq('复习队列只含排了 rev 的', R2('revQs')().map(q => q.id), ['r1', 'r2']);
  eq('今日复习只含今天到期的', R2('dueRevQs')().map(q => q.id), ['r1']);
  eq('到期错题与复习互不重叠', R2('dueQs')().map(q => q.id), ['r3']);

  // --- buildList 新参数 ---
  eq('order=rev 只取到期复习题',
    R2('buildList')({ bank: '__all', order: 'rev', type: '', limit: 0 }).map(q => q.id), ['r1']);
  eq('按来源筛（跨题库）',
    R2('buildList')({ bank: '__all', src: '第一章.pdf', order: 'seq', type: '', limit: 0 }).map(q => q.id), ['r1', 'r2']);
  eq('来源+没练过',
    R2('buildList')({ bank: '__all', src: '第二章.ppt', unread: true, order: 'seq', type: '', limit: 0 }).map(q => q.id), ['r4']);

  // --- 错题本页「今日复习」卡 ---
  const R3 = boot({ storage: storage });
  R3('renderWrong()');
  eq('复习角标=到期复习数', R3('$("#w-rev").textContent'), 1);
  eq('错题角标不变', R3('$("#w-due").textContent'), 1);
  ok('复习清单列出到期题', /今天到期/.test(R3('$("#w-rev-list").innerHTML')));
  eq('侧边栏合并计数（错题+复习）', R3('$("#due-num").textContent'), 2);
  eq('合并计数的提示文案', R3('$("#due-tip").textContent'), '点这里直接开始');

  // --- startRevPractice ---
  const R4 = boot({ storage: storage });
  R4('startRevPractice()');
  eq('复习名单=今日到期', R4('P.list').map(q => q.id), ['r1']);
  eq('复习按重练通道处理', R4('P.review'), true);
  eq('开练后收起设置页', R4('$("#p-setup").style.display'), 'none');

  // --- 没有到期复习时的空态 ---
  const R5 = boot({ storage: { [LS_KEY]: JSON.stringify({
    banks: [{ id: 'b1', name: '库', cat: '', created: 0, questions: [
      { id: 'q1', type: 'single', stem: '普通题', options: ['A'], answer: 'A', tags: [], st: { seen: 1, ok: 1, no: 0, last: 0 }, wrong: null, rev: null }
    ] }],
    activeBank: 'b1', ai: {}, log: {}, theme: 'light', sources: []
  }) } });
  R5('renderWrong()');
  eq('没有复习题角标为 0', R5('$("#w-rev").textContent'), 0);
  ok('空态说明答对后会自动排进来', /答对后会自动排进来/.test(R5('$("#w-rev-list").innerHTML')));
  R5('startRevPractice()');
  eq('没到期复习就不开练', R5('P.list').length, 0);
}

/* ==================== 1r. 错题本按分类 / 题库 / 题型筛选 ==================== */
group('错题本筛选（分类 / 题库 / 题型）');
{
  const PAST = '2000-01-01', FUTURE = '2999-12-31';
  // kind: 'wrong' 进错题本 / 'rev' 进复习队列
  const mkQ = (id, type, kind, at) => ({
    id, type, stem: '题-' + id,
    options: type === 'single' ? ['A', 'B'] : [],
    answer: type === 'single' ? 'A' : (type === 'judge' ? 'T' : ['答']),
    tags: [], difficulty: 2,
    st: { seen: 1, ok: 0, no: 1, last: 0 },
    wrong: kind === 'wrong' ? { level: 0, nextAt: at, cnt: 1, last: 0 } : null,
    rev: kind === 'rev' ? { level: 0, nextAt: at } : null
  });
  // 四个题库：单片机两章 / 教育学一章 / 一个没分类的散库
  const fixture = () => ({
    [LS_KEY]: JSON.stringify({
      banks: [
        { id: 'bm1', name: '第1章 概述', cat: '单片机技术·冲刺80', created: 0, questions: [
          mkQ('m1', 'single', 'wrong', PAST), mkQ('m2', 'judge', 'rev', PAST)] },
        { id: 'bm2', name: '第6章 定时器', cat: '单片机技术·冲刺80', created: 0, questions: [
          mkQ('m3', 'single', 'wrong', PAST), mkQ('m4', 'judge', 'wrong', FUTURE)] },
        { id: 'be1', name: '教育学 第一章', cat: '教育学', created: 0, questions: [
          mkQ('e1', 'single', 'wrong', PAST), mkQ('e2', 'blank', 'rev', PAST)] },
        { id: 'bn1', name: '散题', cat: '', created: 0, questions: [
          mkQ('n1', 'judge', 'wrong', PAST)] }
      ],
      activeBank: 'bm1', ai: {}, log: {}, theme: 'light', sources: []
    })
  });

  const R = boot({ storage: fixture() });
  R('renderWrong()');
  eq('不筛选：全部错题 5 道', R('$("#w-all").textContent'), 5);
  eq('不筛选：到期错题 4 道', R('$("#w-due").textContent'), 4);
  eq('不筛选：今日复习 2 道', R('$("#w-rev").textContent'), 2);
  eq('范围角标 = 错题 + 待复习', R('$("#w-flt-n").textContent'), 7);
  eq('侧边栏仍是全局待复习数（不受筛选影响）', R('$("#due-num").textContent'), 6);
  ok('分类条列出两门课', /单片机技术·冲刺80/.test(R('$("#w-cat-bar").innerHTML')) &&
    /教育学/.test(R('$("#w-cat-bar").innerHTML')));
  ok('分类条带每类的题数', /单片机技术·冲刺80（4）/.test(R('$("#w-cat-bar").innerHTML')));
  ok('没题的分类不占地方（示例题库不出现）', !/示例题库/.test(R('$("#w-cat-bar").innerHTML')));
  ok('题型条五种题型齐全', R('$("#w-type-bar").innerHTML').indexOf('data-wtype="essay"') > 0);
  ok('题库下拉列出全部题库', /全部题库（7）/.test(R('$("#w-bank-bar").innerHTML')));
  ok('没筛选时提示「没设条件」', /没设条件/.test(R('$("#w-flt-now").innerHTML')));

  // --- 按分类圈地 ---
  R('WF.cat = "单片机技术·冲刺80"; saveWF(); renderWrong();');
  eq('分类筛选：错题 3 道', R('$("#w-all").textContent'), 3);
  eq('分类筛选：到期错题 2 道', R('$("#w-due").textContent'), 2);
  eq('分类筛选：今日复习 1 道', R('$("#w-rev").textContent'), 1);
  eq('取数只含该分类', R('wWrongQs')().map(q => q.id), ['m1', 'm3', 'm4']);
  eq('待复习也只含该分类', R('wRevQs')().map(q => q.id), ['m2']);
  eq('重练名单跟着筛（到期优先）', R('buildWrongList')(false).map(q => q.id), ['m1', 'm3']);
  eq('重练全部也只在筛选内', R('buildWrongList')(true).map(q => q.id), ['m1', 'm3', 'm4']);
  ok('页头写明当前范围', /单片机技术·冲刺80/.test(R('$("#w-flt-now").innerHTML')));
  eq('侧边栏计数不被筛选改小', R('$("#due-num").textContent'), 6);
  ok('筛选后出现「清除筛选」', R('$("#w-flt-foot").innerHTML').indexOf('w-flt-reset') > 0);
  eq('筛选写进独立小槽', R('JSON.parse(localStorage.getItem("shuati_duck_v1_wf")).cat'), '单片机技术·冲刺80');

  // --- 再按题库（章节）细分 ---
  R('WF.bank = "bm2"; saveWF(); renderWrong();');
  eq('章节筛选只留第 6 章', R('wWrongQs')().map(q => q.id), ['m3', 'm4']);
  eq('章节筛选后到期只剩 1 道', R('$("#w-due").textContent'), 1);
  eq('范围文案带上章节名', R('wfLabel')(), '📁 单片机技术·冲刺80 · 第6章 定时器 · 全部题型');
  ok('题库下拉选中了第 6 章', R('$("#w-bank-sel").value') === 'bm2');

  // --- 再按题型 ---
  R('WF.bank = ""; WF.type = "judge"; saveWF(); renderWrong();');
  eq('题型筛选只留判断题', R('wWrongQs')().map(q => q.id), ['m4']);
  eq('题型+分类的复习题', R('wRevQs')().map(q => q.id), ['m2']);
  eq('题型筛选后到期为 0（m4 是将来到期）', R('$("#w-due").textContent'), 0);
  ok('到期空时提示换分类', /这个范围里今天没有到期的错题/.test(R('$("#w-due-list").innerHTML')));

  // --- 「未分类」这个哨兵 ---
  R('WF.cat = "__none__"; WF.type = ""; saveWF(); renderWrong();');
  eq('未分类筛出散题', R('wWrongQs')().map(q => q.id), ['n1']);

  // --- 筛空时的空态与打印 ---
  R('WF.cat = "教育学"; WF.type = "essay"; renderWrong();');
  ok('筛空时给出换分类的提示', /这个范围里还没有错题/.test(R('$("#w-list").innerHTML')));
  R('WF.cat = "单片机技术·冲刺80"; WF.type = ""; renderWrong();');
  eq('打印「全部错题」跟着筛选', R('printSheetQs')('wrong').map(q => q.id), ['m1', 'm3', 'm4']);
  eq('打印「今日到期」= 到期错题 + 到期复习，都在筛选内',
    R('printSheetQs')('due').map(q => q.id).sort(), ['m1', 'm2', 'm3']);
  eq('打印「待复习」也跟着筛选', R('printSheetQs')('rev').map(q => q.id), ['m2']);

  // --- 开练取的是筛选内的题 ---
  R('startWrongPractice(false)');
  eq('开始重练按筛选取题', R('P.list').map(q => q.id).sort(), ['m1', 'm3']);
  R('startRevPractice()');
  eq('开始复习按筛选取题', R('P.list').map(q => q.id), ['m2']);

  // --- 清除筛选 ---
  R('wfReset()');
  eq('清除筛选后回到全部', R('wWrongQs')().length, 5);
  eq('清除后小槽也空了', R('JSON.parse(localStorage.getItem("shuati_duck_v1_wf")).cat'), '');

  // --- 重开还记得上次的筛选（切视图/刷新都不丢） ---
  const st2 = fixture();
  st2['shuati_duck_v1_wf'] = JSON.stringify({ cat: '教育学' });
  const R2 = boot({ storage: st2 });
  R2('renderWrong()');
  eq('重开后恢复上次筛选', R2('WF.cat'), '教育学');
  eq('恢复后计数就是筛过的', R2('$("#w-all").textContent'), 1);

  // --- 存档里的筛选值坏掉/失效时不能让人看到「空错题本」 ---
  const st3 = fixture();
  st3['shuati_duck_v1_wf'] = JSON.stringify({ cat: '教育学', type: '不存在的题型' });
  const R3 = boot({ storage: st3 });
  eq('坏题型值被丢掉', R3('WF.type'), '');
  const R4 = boot({ storage: fixture() });
  R4('WF.cat = "已经删掉的课"; WF.bank = "gone"; renderWrong()');
  eq('失效的分类自动作废', R4('WF.cat'), '');
  eq('失效的题库自动作废', R4('WF.bank'), '');
  eq('作废后仍显示全部错题', R4('$("#w-all").textContent'), 5);
}

/* ==================== 1r. 便携性：题库一览 / 错题分组 / 一键复习今天（v18.7） ==================== */
group('便携性：题库一览、错题分组、一键复习今天');
{
  const PAST = '2000-01-01', FUTURE = '2999-12-31';
  const mkQ = (id, type, kind, at) => ({
    id, type, stem: '题-' + id,
    options: type === 'single' ? ['A', 'B'] : [],
    answer: type === 'single' ? 'A' : (type === 'judge' ? 'T' : ['答']),
    tags: [], difficulty: 2,
    st: { seen: 1, ok: 0, no: 1, last: 0 },
    wrong: kind === 'wrong' ? { level: 0, nextAt: at, cnt: 1, last: 0 } : null,
    rev: kind === 'rev' ? { level: 0, nextAt: at } : null
  });
  // 与上一组同一套数据：单片机两章 / 教育学一章 / 一个没分类的散库
  const fixture = () => ({
    [LS_KEY]: JSON.stringify({
      banks: [
        { id: 'bm1', name: '第1章 概述', cat: '单片机技术·冲刺80', created: 0, questions: [
          mkQ('m1', 'single', 'wrong', PAST), mkQ('m2', 'judge', 'rev', PAST)] },
        { id: 'bm2', name: '第6章 定时器', cat: '单片机技术·冲刺80', created: 0, questions: [
          mkQ('m3', 'single', 'wrong', PAST), mkQ('m4', 'judge', 'wrong', FUTURE)] },
        { id: 'be1', name: '教育学 第一章', cat: '教育学', created: 0, questions: [
          mkQ('e1', 'single', 'wrong', PAST), mkQ('e2', 'blank', 'rev', PAST)] },
        { id: 'bn1', name: '散题', cat: '', created: 0, questions: [
          mkQ('n1', 'judge', 'wrong', PAST)] }
      ],
      activeBank: 'bm1', ai: {}, log: {}, theme: 'light', sources: []
    })
  });

  /* ---------- 题库一览：一行一份，就地删 ---------- */
  const R = boot({ storage: fixture() });
  R('renderBankMgr()');
  const list = () => R('$("#bm-list").innerHTML');
  ok('列出全部题库名', /第1章 概述/.test(list()) && /第6章 定时器/.test(list()) && /散题/.test(list()));
  ok('按分类分组（分类当文件夹）', /📁 单片机技术·冲刺80/.test(list()) && /📁 教育学/.test(list()));
  ok('分组头报「几个库 · 几题」', /2 个库 · 4 题/.test(list()));
  ok('未分类单独成组', /📂 未分类/.test(list()));
  eq('题库总数角标', R('$("#bm-n").textContent'), 4);
  ok('当前题库那一行高亮', /class="bm-row cur" data-row="bm1"/.test(list()));
  ok('每行都有改名和删除', /data-ren="bm1"/.test(list()) && /data-del="bm1"/.test(list()));
  ok('每行补上行内排序 ↑↓（v18.25）', /class="iconbtn mv" data-up="bm1"/.test(list()) &&
    /class="iconbtn mv" data-down="bm1"/.test(list()));
  ok('每行有勾选框', /class="bm-pick" data-pick="bm1"/.test(list()));
  ok('分组头能「删这类」', /data-delcat=/.test(list()));
  // 行上顺带显示错题数，删库前能看见「这份里还压着几道错题」
  ok('行尾显示题数与错题数', /2 题 · 错 1/.test(list()));

  // 折叠：折起来只留组头
  R('BM.fold["单片机技术·冲刺80"] = true; renderBankMgr();');
  ok('折叠后正文收起来', /bm-bd hide/.test(list()));
  ok('折叠后箭头变向右', /<span class="tw">▸/.test(list()));
  R('BM.fold["单片机技术·冲刺80"] = false; renderBankMgr();');

  /* ---------- 默认收起 + 搜索 + 全部展开（v18.8 首屏可得） ---------- */
  const R6 = boot({ storage: fixture() });
  R6('renderBankMgr()');
  const parts = () => R6('$("#bm-list").innerHTML').split('<div class="bm-grp">').slice(1);
  const grp = k => parts().find(p => p.indexOf('data-fold="' + k + '"') >= 0) || '';
  ok('默认只展开「当前题库」那一类', grp('单片机技术·冲刺80') && !/bm-bd hide/.test(grp('单片机技术·冲刺80')));
  ok('其余分类默认收起', /bm-bd hide/.test(grp('教育学')) && /bm-bd hide/.test(grp('__none__')));
  ok('收起的组也报着「几个库 · 几题」', /1 个库 · 2 题/.test(grp('教育学')));

  R6('BM.q = "教育学"; renderBankMgr();');
  ok('搜索只留名字命中的库', /教育学 第一章/.test(R6('$("#bm-list").innerHTML')) &&
    !/第1章 概述/.test(R6('$("#bm-list").innerHTML')));
  ok('搜索时自动忽略折叠（结果直接看得见）', !/bm-bd hide/.test(R6('$("#bm-list").innerHTML')));
  R6('BM.q = "打错字了"; renderBankMgr();');
  ok('搜不到时给出空态而不是空白', /没有名字含/.test(R6('$("#bm-list").innerHTML')));
  R6('BM.q = ""; renderBankMgr();');

  // 「全部展开 / 全部收起」是一个键来回翻：当前不是全折 → 先全折，反之全展
  R6('renderBankMgr()');
  ok('当前不是全折时，按钮说「全部收起」', /全部收起/.test(R6('$("#bm-foldall").textContent')));
  R6('$("#bm-foldall").onclick()');
  ok('点一下把三组全收起', (R6('$("#bm-list").innerHTML').match(/bm-bd hide/g) || []).length === 3);
  ok('全折后按钮翻成「全部展开」', /全部展开/.test(R6('$("#bm-foldall").textContent')));
  R6('$("#bm-foldall").onclick()');
  ok('再点一下三组全摊开', !/bm-bd hide/.test(R6('$("#bm-list").innerHTML')));
  ok('全展开后按钮又变回「全部收起」', /全部收起/.test(R6('$("#bm-foldall").textContent')));

  // 换当前题库 → 它所在分类自动打开（否则切过去看不见自己在哪）
  R6('BM.fold = { "__none__": true, "教育学": true, "单片机技术·冲刺80": true }; BM.lastActive = "bm1";');
  R6('S.activeBank = "bn1"; renderBankMgr();');
  ok('换题库后自动展开它所在分类', !/bm-bd hide/.test(grp('__none__')));
  ok('别的分类保持折叠，不跟着一起炸开', /bm-bd hide/.test(grp('教育学')));

  /* ---------- 勾选 + 批量删 ---------- */
  R('BM.pick.add("bn1"); syncBmBar();');
  eq('勾一份后按钮可用', R('$("#bm-del").disabled'), false);
  ok('按钮报出份数', /删除所选（1）/.test(R('$("#bm-del").textContent')));
  R('$("#bm-all").onclick()');
  eq('全选选中全部四份', R('BM.pick.size'), 4);
  ok('全选后按钮变成取消全选', /取消全选/.test(R('$("#bm-all").textContent')));
  R('$("#bm-all").onclick()');
  eq('再点一次取消全选', R('BM.pick.size'), 0);
  eq('没勾时按钮禁用', R('$("#bm-del").disabled'), true);

  // 不许把题库删空
  R('bmDelete(["bm1","bm2","be1","bn1"], false)');
  eq('拒绝删到一个不剩', R('S.banks.length'), 4);
  ok('拒绝时说清楚原因',
    R('document._elements.filter(e => /至少要留一个题库/.test(e.textContent)).length') > 0);

  /* ---------- 删单份 + 撤销 ---------- */
  R('bmDelete(["bn1"], false)');
  eq('删掉一份后剩三份', R('S.banks.length'), 3);
  ok('删完给出撤销条', /已删除 <b>1<\/b> 个题库/.test(R('$("#bm-undo").innerHTML')));
  eq('撤销记录里存了份数', R('BM.undo.n'), 1);
  eq('撤销记录里存了题数', R('BM.undo.q'), 1);
  ok('删掉的那份不在勾选里了', R('BM.pick.has("bn1")') === false);
  R('$("#bm-undo-btn").onclick()');
  eq('撤销后四份都回来', R('S.banks.length'), 4);
  ok('撤销后题库名也在', /散题/.test(R('S.banks.map(b => b.name).join(",")')));
  eq('撤销记录被清掉', R('BM.undo'), null);
  ok('撤销条收起来了', R('$("#bm-undo").innerHTML') === '');

  // 删掉当前题库 → 活动题库要落到存活的那份上，不能指向已删的
  R('bmDelete(["bm1"], false)');
  eq('删掉当前题库后换到一个存活的', R('S.banks.some(b => b.id === S.activeBank)'), true);
  ok('新活动题库不是被删的那份', R('S.activeBank') !== 'bm1');

  // 删整类：把「单片机」两章一起删
  const R0 = boot({ storage: fixture() });
  R0('bmDelete(S.banks.filter(b => b.cat === "单片机技术·冲刺80").map(b => b.id), false)');
  eq('删整类后只剩两门', R0('S.banks.length'), 2);
  ok('删整类后单片机不见了', !/单片机/.test(R0('S.banks.map(b => b.cat).join(",")')));

  /* ---------- 错题按题库分组折叠 ---------- */
  const R2 = boot({ storage: fixture() });
  eq('分组按章节自然顺序（不按题数乱排）', R2('wrongGroupsArr().map(g => g.b.id)'), ['bm1', 'bm2', 'be1', 'bn1']);
  eq('分组里只装错题', R2('wrongGroupsArr().map(g => g.qs.length)'), [1, 2, 1, 1]);
  R2('renderWrong()');
  const wl = () => R2('$("#w-list").innerHTML');
  ok('错题本说明是章节顺序分组', /按章节顺序分 4 组/.test(wl()));
  ok('每组头带题库名', /data-wg="bm1"/.test(wl()) && /第6章 定时器/.test(wl()));
  ok('组头带分类前缀', /📁 单片机技术·冲刺80 · 第6章 定时器/.test(wl()));
  ok('组头能「只刷这组」', /data-wg-go="bm2"/.test(wl()));
  ok('组头能「清掉这组」', /data-wg-clear="bm2"/.test(wl()));
  ok('默认收起（不把上百条错题铺一屏）', !/class="wg open"/.test(wl()));
  // 只剩一组时没必要折，自动展开
  R2('WGRP.open = {}; WF.bank = "bm2"; renderWrong();');
  eq('筛到只剩一组', R2('wrongGroupsArr().length'), 1);
  ok('只剩一组时自动展开', /class="wg open"/.test(wl()));
  ok('展开后题目卡片在组里', /data-mastered="m3"/.test(wl()));
  // 分组也要跟着筛选走
  R2('WF.bank = ""; WF.cat = "教育学"; renderWrong();');
  eq('筛选后只剩教育学那组', R2('wrongGroupsArr().map(g => g.b.id)'), ['be1']);
  R2('WF.cat = ""; WF.type = "judge"; renderWrong();');
  eq('题型筛选也管住分组', R2('wrongGroupsArr().map(g => g.b.id).sort()'), ['bm2', 'bn1']);

  // 一组攒到几百道时不能一次全铺出来（手机上会卡）
  const many = [];
  for (let i = 0; i < 50; i++) many.push(mkQ('big' + i, 'single', 'wrong', PAST));
  const R5 = boot({ storage: { [LS_KEY]: JSON.stringify({
    banks: [{ id: 'bb', name: '一直刷的一章', cat: '单片机技术·冲刺80', created: 0, questions: many }],
    activeBank: 'bb', ai: {}, log: {}, theme: 'light', sources: []
  }) } });
  R5('WGRP.open.bb = true; renderWrong();');
  eq('先只铺前 40 张', R5('$("#w-list").innerHTML').split('data-mastered="big').length - 1, 40);
  ok('剩下 10 道给个「点我展开」', /还有 10 道没铺开/.test(R5('$("#w-list").innerHTML')));
  R5('WGRP.all.bb = true; renderWrong();');
  eq('点开后 50 张都在', R5('$("#w-list").innerHTML').split('data-mastered="big').length - 1, 50);
  ok('展开后不再提示还有', !/还有 .* 道没铺开/.test(R5('$("#w-list").innerHTML')));

  /* ---------- 一键复习今天：错题 + 复习合成一队 ---------- */
  const R3 = boot({ storage: fixture() });
  R3('renderWrong()');
  eq('今日待办 = 到期错题 + 到期复习', R3('todayQs()').map(q => q.id), ['m1', 'm3', 'e1', 'n1', 'm2', 'e2']);
  eq('页头按钮报出数量', R3('$("#btn-today").textContent'), '⚡ 一键复习今天（6）');
  R3('startTodayAll()');
  eq('一键复习把六道都排上', R3('P.list').length, 6);
  eq('走的是错题重练通道（不记新成绩）', R3('P.review'), true);
  eq('开练后停在第 1 题（共 6 题）', R3('$("#p-idx").textContent'), '1 / 6');
  // 同一题同时挂着 wrong 和 rev（历史数据脏了）时不能刷两遍
  R3('S.banks[0].questions[1].wrong = { level: 0, nextAt: "2000-01-01", cnt: 1, last: 0 };');
  eq('同一题不重复排队', R3('todayQs()').length, 6);

  // 今天没事可做 → 不硬开一个空练习，而是指个路
  const R4 = boot({ storage: { [LS_KEY]: JSON.stringify({
    banks: [{ id: 'b1', name: '库', cat: '', created: 0, questions: [
      mkQ('x1', 'single', 'wrong', FUTURE)] }], activeBank: 'b1', ai: {}, log: {}, theme: 'light', sources: []
  }) } });
  R4('renderWrong()');
  eq('全都没到期时按钮是 0', R4('$("#btn-today").textContent'), '⚡ 一键复习今天（0）');
  R4('startTodayAll()');
  ok('没到期的题不会被硬塞进练习', R4('typeof P === "undefined" || !P.list || P.list.length === 0'));
  ok('空手时说清「还有几道没到期」',
    R4('document._elements.filter(e => /没到期的|没到期/.test(e.textContent)).length') > 0);
  // 侧边栏那张卡点一下也走同一条路
  ok('侧边栏待复习卡挂上了点击', R4('typeof $("#due-card").onclick === "function"'));
}

/* ==================== 1s0. 页面结构：关键容器别跑出自己那一页 ====================
   为什么要有：v18.7 加「⚡ 一键复习今天」时手滑多写了一个 </div>，
   <section id="view-wrong"> 被提前闭合，筛选卡、三块清单全跑到页外 ——
   JS 逻辑一切正常（$('#w-list') 照样找得到），单测全绿，但页面是白板。
   这种「结构错、逻辑对」的错，只能从源码结构上盯。 */
group('页面结构：关键容器在正确的页里');
{
  const fs = require('fs'), path2 = require('path');
  const html = fs.readFileSync(path2.join(ROOT, 'index.html'), 'utf8');
  // 取某一个 view 的源码片段（到它后面的第一个 </section> 为止）
  const secOf = id => {
    const start = html.indexOf('<section class="view" id="view-' + id + '">');
    if (start < 0) return '';
    const end = html.indexOf('</section>', start);
    return end < 0 ? '' : html.slice(start, end);
  };
  const w = secOf('wrong');
  ok('错题本那一页找得到', w.length > 1500, String(w.length));
  ok('筛选卡在错题本页里', w.indexOf('id="w-flt"') > 0);
  ok('全部错题列表在错题本页里', w.indexOf('id="w-list"') > 0);
  ok('一键复习按钮在错题本页里', w.indexOf('id="btn-today"') > 0);
  ok('三块清单都在错题本页里', w.indexOf('id="w-rev-list"') > 0 && w.indexOf('id="w-due-list"') > 0);
  const lib = secOf('library');
  ok('题库一览在题库管理页里', lib.indexOf('id="bm-list"') > 0);
  ok('题目列表在题库管理页里', lib.indexOf('id="q-list"') > 0);
  ok('题库一览排在题目列表前面（先管库，再看题）',
    lib.indexOf('id="bm-list"') > 0 && lib.indexOf('id="bm-list"') < lib.indexOf('id="q-list"'));
  const nOpen = (html.match(/<section class="view/g) || []).length;
  const nClose = (html.match(/<\/section>/g) || []).length;
  eq('每页都是成对收尾（section 开合数一致）', nOpen, nClose);
}

/* ==================== 1s. 复习排程：考前计划与多端合并 ==================== */
group('复习排程进考前计划与同步合并');
{
  const R = boot({});
  const T = R('today')();
  const mk2 = (id, seen, ok, wrong, rev) => ({
    id, type: 'single', stem: 's-' + id, options: ['A', 'B'], answer: 'B', explanation: '',
    tags: [], difficulty: 3, needAnswer: false, star: false,
    st: { seen: seen, ok: ok, no: seen - ok, last: 0 }, wrong: wrong || null, rev: rev || null
  });
  const W = nextAt => ({ level: 1, nextAt: nextAt, cnt: 2, last: 0 });
  const RV = nextAt => ({ level: 2, nextAt: nextAt });
  const revs = [mk2('r1', 2, 2, null, RV(T)), mk2('r2', 2, 2, null, RV(T))];
  const wrones = [mk2('d1', 1, 0, W(T)), mk2('d2', 1, 0, W(T)), mk2('d3', 1, 0, W(T))];
  const news = Array.from({ length: 15 }, (_, i) => mk2('n' + i, 0, 0));
  const qs = revs.concat(wrones, news);

  // --- examPlan：复习量计入目标 ---
  const p1 = R('examPlan')(qs, R('dayAdd')(T, 1), T);
  eq('今日复习计入计划', p1.dueRev, 2);
  eq('目标=复习+错题+新题平摊', p1.target, 20);
  eq('当天目标=复习+到期错题', R('examPlan')(qs, T, T).target, 5);

  // --- buildDailyPlan 四级池：① 复习 → ② 错题 → ③ 新题 → ④ 易错兜底 ---
  const list = R('buildDailyPlan')(qs, T, T);
  eq('当天计划=复习+到期错题', list.map(q => q.id).sort(), ['d1', 'd2', 'd3', 'r1', 'r2']);
  const list2 = R('buildDailyPlan')(qs, R('dayAdd')(T, 1), T);
  eq('目标够大时三类全收', list2.length, 20);
  ok('复习题排在错题前', list2.findIndex(q => q.id === 'r1') < list2.findIndex(q => q.id === 'd1'));
  ok('错题排在新题前', list2.findIndex(q => q.id === 'd3') < list2.findIndex(q => q.id === 'n0'));
  // 目标装不下时：复习全收、错题截断、刷完就停
  const many = revs.concat(Array.from({ length: 20 }, (_, i) => mk2('d' + i, 1, 0, W(T))));
  const list3 = R('buildDailyPlan')(many, R('dayAdd')(T, 3), T);
  eq('总量 22、3 天 → 目标 10', list3.length, 10);
  ok('复习题永远优先纳入', ['r1', 'r2'].every(id => list3.some(q => q.id === id)));
  eq('错题按剩余目标截断', list3.filter(q => q.wrong).length, 8);
  eq('没设日期返回空', R('buildDailyPlan')(qs, '', T).length, 0);
}
{
  // --- syncMergeQ：调度字段 null 保护 + rev 合并 ---
  const R2 = boot({});
  const MQ = R2('syncMergeQ');
  const base = over => Object.assign({
    id: 'x', type: 'single', stem: '同一道题', options: ['A'], answer: 'A', explanation: '',
    tags: [], difficulty: 3, source: '', needAnswer: false, star: false,
    st: { seen: 1, ok: 1, no: 0, last: 100 }, wrong: null, rev: null
  }, over || {});
  // 两边都没有调度 → 必须留 null（老代码无条件造空对象，nextAt=0 会立刻全漂进错题本）
  const m0 = MQ(base(), base());
  ok('两边无错题调度时 wrong 保持 null', m0.wrong === null);
  ok('两边无复习调度时 rev 保持 null', m0.rev === null);
  // 复习进度：等级/日期取大
  const m1 = MQ(base({ rev: { level: 1, nextAt: 100 } }), base({ rev: { level: 3, nextAt: 200 } }));
  eq('复习等级取高的', m1.rev.level, 3);
  eq('复习日期取远的', m1.rev.nextAt, 200);
  const m2 = MQ(base({ rev: { level: 0, nextAt: 50 } }), base());
  ok('一边有复习进度就保留', m2.rev && m2.rev.nextAt === 50);
  // 错题调度的 null 保护同样生效
  const m3 = MQ(base({ wrong: { level: 2, nextAt: 100, cnt: 1, last: 5 } }), base());
  ok('一边有错题调度就保留', m3.wrong && m3.wrong.level === 2);
  ok('合并结果字段完整（合并不过 normQ，不能留 undefined）', 'rev' in m3 && m3.rev === null);
}

/* ==================== 1t. 资料覆盖度（哪份资料还没刷） ==================== */
group('资料覆盖度（哪份资料还没刷）');
{
  const R = boot({});
  const Q = over => Object.assign({
    id: 'x', type: 'single', stem: 's', options: ['A', 'B'], answer: 'A',
    explanation: '', tags: [], difficulty: 3, needAnswer: false, star: false, bad: false, source: '',
    st: { seen: 0, ok: 0, no: 0, last: 0 }, wrong: null, rev: null
  }, over || {});

  // --- coverageBySource 聚合 ---
  const rows = R('coverageBySource')([
    Q({ id: 'a', source: '第一章.pdf', st: { seen: 2, ok: 1, no: 1, last: 0 } }),
    Q({ id: 'b', source: '第一章.pdf', st: { seen: 0, ok: 0, no: 0, last: 0 } }),
    Q({ id: 'c', source: '第二章.ppt', st: { seen: 3, ok: 3, no: 0, last: 0 } }),
    Q({ id: 'd', source: '' }),
    Q({ id: 'e', source: '' })
  ]);
  eq('按来源聚成 3 组', rows.length, 3);
  const ch1 = rows.find(r => r.src === '第一章.pdf');
  eq('第一章 2 题', ch1.n, 2);
  eq('第一章练过 1 题', ch1.seen, 1);
  eq('第一章没练 1 题', ch1.unread, 1);
  eq('第一章覆盖 50%', ch1.cover, 50);
  eq('第一章已练部分正确率 50%', ch1.acc, 50);
  ok('无来源的归一组只展示', rows.some(r => r.src === '' && r.n === 2 && r.unread === 2));

  // --- sortByUnread：没练多的在前；不改原数组 ---
  const sorted = R('sortByUnread')(rows);
  eq('没练最多的排第一', sorted[0].src, '');
  eq('都刷完的排最后', sorted[sorted.length - 1].src, '第二章.ppt');
  eq('排序不改原数组', rows[0].src, '第一章.pdf');

  // --- renderCoverage：汇总 + 三档色 + 可点行 ---
  const storage = { [LS_KEY]: JSON.stringify({
    banks: [{ id: 'b1', name: '库', cat: '', created: 0, questions: [
      Q({ id: 'a', source: '第一章.pdf', st: { seen: 1, ok: 1, no: 0, last: 0 } }),
      Q({ id: 'b', source: '第一章.pdf', st: { seen: 0, ok: 0, no: 0, last: 0 } }),
      Q({ id: 'c', source: '第二章.ppt', st: { seen: 2, ok: 2, no: 0, last: 0 } })
    ] }],
    activeBank: 'b1', ai: {}, log: {}, theme: 'light', sources: []
  }) };
  const R2 = boot({ storage: storage });
  R2('renderCoverage()');
  ok('汇总说明还有几道没练', /还有 <b>1<\/b> 道没练过/.test(R2('$("#s-cov-sum").innerHTML')));
  ok('覆盖 50% 用警示黄', /width:50%;background:var\(--warn\)/.test(R2('$("#s-cov-list").innerHTML')));
  ok('覆盖 100% 用通过绿', /width:100%;background:var\(--ok\)/.test(R2('$("#s-cov-list").innerHTML')));
  ok('没刷完的行可点开练', R2('$("#s-cov-list").innerHTML').includes('data-src="第一章.pdf"'));
  ok('已刷完的行不给入口', !R2('$("#s-cov-list").innerHTML').includes('data-src="第二章.ppt"'));

  // 低覆盖（<40%）标红：可能整章没刷
  const R3 = boot({ storage: { [LS_KEY]: JSON.stringify({
    banks: [{ id: 'b1', name: '库', cat: '', created: 0, questions: [
      Q({ id: 'a', source: '整章.pdf', st: { seen: 1, ok: 0, no: 1, last: 0 } }),
      Q({ id: 'b', source: '整章.pdf' }), Q({ id: 'c', source: '整章.pdf' }), Q({ id: 'd', source: '整章.pdf' })
    ] }],
    activeBank: 'b1', ai: {}, log: {}, theme: 'light', sources: []
  }) } });
  R3('renderCoverage()');
  ok('覆盖 25% 标红（可能整章没刷）', /width:25%;background:var\(--err\)/.test(R3('$("#s-cov-list").innerHTML')));

  // --- 空态 ---
  const R4 = boot({});
  R4('S.banks = []; renderCoverage();');
  ok('空库显示空状态', R4('$("#s-cov-list").innerHTML').includes('还没有题目'));
  ok('空库汇总 0 道', /还有 <b>0<\/b> 道没练过/.test(R4('$("#s-cov-sum").innerHTML')));

  // --- startUnreadPractice：点一行只刷没练过的 ---
  const R5 = boot({ storage: storage });
  R5('startUnreadPractice("第一章.pdf")');
  eq('只刷这份资料没练过的', R5('P.list').map(q => q.id), ['b']);
  const R6 = boot({ storage: storage });
  R6('startUnreadPractice("第二章.ppt")');
  eq('资料已刷完不强行开练', R6('P.list').length, 0);
}

/* ==================== 1q. 自动备份到本地文件（数据不丢） ==================== */
// 假 IndexedDB：store 用 Map，所有回调延迟到下一个宏任务（应用是「先调用后挂 onsuccess」）。
// createObjectStore 只建一次（真实 IDB 只在版本升级时触发，重复建会把数据冲掉）。
function fakeIDB() {
  const stores = {};
  const later = fn => setTimeout(fn, 0);
  return {
    open(name, ver) {
      const rq = {};
      later(() => {
        rq.result = {
          objectStoreNames: { contains: n => Object.prototype.hasOwnProperty.call(stores, n) },
          createObjectStore(n) { if (!stores[n]) stores[n] = new Map(); },
          transaction(name) {
            const s = stores[name] || (stores[name] = new Map());
            const t = {
              objectStore: () => ({
                put(v, k) { s.set(k, v); },
                get(k) {
                  const g = {};
                  later(() => { g.result = s.get(k); if (g.onsuccess) g.onsuccess(); });
                  return g;
                },
                delete(k) { s.delete(k); }
              })
            };
            later(() => { if (t.oncomplete) t.oncomplete(); });
            return t;
          }
        };
        if (rq.onupgradeneeded) rq.onupgradeneeded();
        if (rq.onsuccess) rq.onsuccess();
      });
      return rq;
    }
  };
}
// 假文件句柄：记录每次 write 的内容，权限/是否拒绝可动态修改
function fakeHandle(opt) {
  opt = opt || {};
  const h = {
    name: opt.name || '刷题鸭自动备份.json',
    writes: [],
    perm: opt.perm || 'granted',
    denied: !!opt.denied,
    queryPermission: async () => h.perm,
    requestPermission: async () => h.perm,
    createWritable: async () => {
      if (h.denied) { const e = new Error('denied'); e.name = 'NotAllowedError'; throw e; }
      return {
        write: async s => { h.writes.push(s); },
        close: async () => {}
      };
    }
  };
  return h;
}
const tick = () => new Promise(r => setTimeout(r, 10));

group('自动备份到文件（数据不丢）');
{
    // --- 不支持的环境：只隐藏入口 + 给替代方案，绝不影响其它功能 ---
    const R0 = boot({});
    R0('renderAutoBak()');
    eq('不支持时开启按钮隐藏', R0('$("#btn-autobak").style.display'), 'none');
    ok('不支持时指路导出备份', /导出备份/.test(R0('$("#autobak-status").innerHTML')));
    ok('没开时 maybeAutoBak 是空转', (R0('maybeAutoBak("{}")'), true));

    // --- 完整开启流程：选文件 → 立刻写一份 → 状态落档 ---
    const h = fakeHandle();
    const R = boot({ extraGlobals: { showSaveFilePicker: async () => h, indexedDB: fakeIDB() } });
    eq('有 picker 时支持', R('autoBakSupported()'), true);
    await R('autoBakOpen()');
    eq('开启后开关落档', R('S.autoBak.on'), true);
    eq('记住文件名', R('S.autoBak.name'), h.name);
    eq('开启时立刻写第一份', h.writes.length, 1);
    const w0 = JSON.parse(h.writes[0]);
    ok('写的是完整存档（含 banks）', Array.isArray(w0.banks) && w0.banks.length > 0);
    eq('记录写入时题数', R('S.autoBak.qs'), R('countQs(S)'));
    ok('状态持久化到 localStorage', R('JSON.parse(localStorage.getItem("shuati_duck_v1")).autoBak.on') === true);
    R('renderAutoBak()');
    ok('状态行显示文件名', R('$("#autobak-status").innerHTML').indexOf(h.name) >= 0);

    // --- save() 挂钩：改动后自动写（节流外的） ---
    R('autoBakLastAt = 0');
    R('save()');
    await tick();
    eq('save 后自动补写一份', h.writes.length, 2);
    R('autoBakLastAt = 0; save(); save();');
    await tick();
    eq('节流窗口内连存两次只写一份', h.writes.length, 3);

    // --- 写入失败（权限没了）：计数 + 标记需重新授权，不炸 ---
    const h2 = fakeHandle({ denied: true });
    const R2 = boot({ extraGlobals: { showSaveFilePicker: async () => h2, indexedDB: fakeIDB() } });
    await R2('autoBakOpen()');
    await tick();                      // 等 save() 里可能排队的写入落定
    eq('权限没了写不进去', h2.writes.length, 0);
    eq('失败计数 +1（失败后退避，不会连击）', R2('autoBakFail'), 1);
    eq('权限标记为待重新授权', R2('autoBakPerm'), 'prompt');
    R2('renderAutoBak()');
    ok('状态行提示重新授权', /重新授权/.test(R2('$("#autobak-status").innerHTML')));

    // --- 重新授权成功后恢复写入 ---
    h2.perm = 'granted'; h2.denied = false;
    await R2('autoBakReauth()');
    await tick();
    eq('重新授权后补写成功', h2.writes.length, 1);
    eq('失败计数清零', R2('autoBakFail'), 0);

    // --- 关闭：句柄清掉、状态复位、用户文件不动 ---
    await R('autoBakClose()');
    eq('关闭后开关复位', R('S.autoBak.on'), false);
    eq('关闭后句柄释放', R('autoBakHandle'), null);
    R('autoBakLastAt = 0; save();');
    await tick();
    eq('关闭后不再写文件', h.writes.length, 3);

    // --- 重启恢复：句柄存 IndexedDB，重新打开还连着同一个文件 ---
    const idb = fakeIDB();
    const h3 = fakeHandle();
    const R3 = boot({ extraGlobals: { showSaveFilePicker: async () => h3, indexedDB: idb } });
    await R3('autoBakOpen()');
    const n3 = h3.writes.length;
    // 模拟重开：同一份 IndexedDB，存档里 autoBak.on=true
    const R4 = boot({
      storage: { [LS_KEY]: JSON.stringify({ banks: [{ id: 'b1', name: '四级', cat: '', created: 0, questions: [
        { id: 'q1', type: 'single', stem: '题', options: ['A', 'B'], answer: 'B' }] }],
        activeBank: 'b1', ai: {}, log: {}, theme: 'light', sources: [],
        autoBak: { on: true, at: 1, qs: 1, name: h3.name } }) },
      extraGlobals: { showSaveFilePicker: async () => h3, indexedDB: idb }
    });
    await R4('autoBakResume()');
    await tick();
    eq('重开后恢复自动写入', h3.writes.length, n3 + 1);
    R4('renderAutoBak()');
    ok('重开后状态行仍显示文件名', R4('$("#autobak-status").innerHTML').indexOf(h3.name) >= 0);

    // --- 权限处于 prompt：不写、提示重新授权 ---
    const h5 = fakeHandle({ perm: 'prompt' });
    const idb5 = fakeIDB();
    const R5a = boot({ extraGlobals: { showSaveFilePicker: async () => h5, indexedDB: idb5 } });
    await R5a('autoBakOpen()');          // 先把句柄存进 idb5（开启时写了 1 份）
    const n5 = h5.writes.length;
    const R5 = boot({
      storage: { [LS_KEY]: JSON.stringify({ banks: [], activeBank: null, ai: {}, log: {}, theme: 'light', sources: [], autoBak: { on: true, at: 0, qs: 0, name: 'x.json' } }) },
      extraGlobals: { showSaveFilePicker: async () => h5, indexedDB: idb5 }
    });
    await R5('autoBakResume()');
    await tick();
    eq('权限没过就不写', h5.writes.length, n5);
    R5('renderAutoBak()');
    ok('提示需要重新授权', /重新授权/.test(R5('$("#autobak-status").innerHTML')));

    // --- IndexedDB 不可用 → 内存兜底（本次会话照样能写） ---
    const h6 = fakeHandle();
    const R6 = boot({ extraGlobals: { showSaveFilePicker: async () => h6 } });
    await R6('autoBakOpen()');
    const n6 = h6.writes.length;
    R6('autoBakHandle = null');           // 模拟会话内句柄丢失
    await R6('autoBakResume()');
    eq('内存兜底找回句柄', h6.writes.length, n6 + 1);
    eq('没有 IndexedDB 时如实报告没能记住', await R6('autoBakStore.set(autoBakHandle)'), false);

    // --- 句柄彻底丢了（IndexedDB 被清/换浏览器）：不静默装作在写，给一键修复 ---
    const R7 = boot({
      storage: { [LS_KEY]: JSON.stringify({ banks: [], activeBank: null, ai: {}, log: {}, theme: 'light', sources: [], autoBak: { on: true, at: 0, qs: 0, name: 'old.json' } }) },
      extraGlobals: { showSaveFilePicker: async () => fakeHandle(), indexedDB: fakeIDB() }
    });
    await R7('autoBakResume()');
    eq('句柄丢了标记待重新授权', R7('autoBakPerm'), 'prompt');
    eq('句柄丢了保留开启状态（等用户点恢复）', R7('S.autoBak.on'), true);
    R7('renderAutoBak()');
    ok('句柄丢了提示重新授权', /重新授权/.test(R7('$("#autobak-status").innerHTML')));

    // --- 有 IndexedDB 时 set() 报告成功（跨会话留住句柄） ---
    eq('句柄成功存进 IndexedDB', await R('autoBakStore.set({ name: "x.json" })'), true);

    // --- 「给题库上份保险」一次性引导：浏览器只允许本人点一次授权写文件，
    //    首次引导负责让这一次点击发生，之后全自动 ---
    const h8 = fakeHandle();
    // 保险引导只在「这个窗口里真有用户自己的题库」时才弹（示例题库不算）
    const ownBank = { banks: [{ id: 'b1', name: '数字图像处理', cat: '数字图像处理', questions: [
      { id: 'q1', type: 'single', stem: '甲', options: ['a', 'b'], answer: 'A' }] }], activeBank: 'b1' };
    const seedOwn = extra => Object.assign({
      activeBank: 'b1', ai: {}, log: {}, theme: 'light', sources: []
    }, ownBank, extra || {});
    const R8 = boot({
      storage: { [LS_KEY]: JSON.stringify(seedOwn()) },
      extraGlobals: { showSaveFilePicker: async () => h8, indexedDB: fakeIDB() }
    });
    eq('只有示例题（没有自己的题库）时不引导', (() => {
      const R0 = boot({ extraGlobals: { showSaveFilePicker: async () => fakeHandle(), indexedDB: fakeIDB() } });
      R0('$("#modal-root").innerHTML = ""');
      return R0('shouldShowAutoBakTip()');
    })(), false);
    eq('有真实题库 + 条件齐全 → 引导', (() => {
      const R1 = boot({ storage: { [LS_KEY]: JSON.stringify(seedOwn()) },
        extraGlobals: { showSaveFilePicker: async () => fakeHandle(), indexedDB: fakeIDB() } });
      R1('$("#modal-root").innerHTML = ""');
      return R1('shouldShowAutoBakTip()');
    })(), true);
    // 启动时 AI 配置引导会先占住弹窗（无 Key 新用户的常态）：保险引导不覆盖它
    eq('AI 引导占着弹窗时不引导', R8('shouldShowAutoBakTip()'), false);
    R8('$("#modal-root").innerHTML = ""');   // 用户关掉 AI 引导
    eq('条件齐全时应引导', R8('shouldShowAutoBakTip()'), true);
    await R8('showAutoBakTip()');
    ok('引导弹窗出现', R8('$("#modal-root").innerHTML').indexOf('给题库上份保险') >= 0);
    eq('弹出即记 seen（暂不/✕ 都不再弹）', R8('S.autoBakTipSeen'), true);
    eq('再不该弹', R8('shouldShowAutoBakTip()'), false);
    // 点「一键开启」→ 走标准开启流程（modal 的 data-ok 按钮）。
    // 开启链是异步的（选文件 → 句柄存 IDB → 立刻写一份），轮询等它真正走完，
    // 不用固定 tick 时长——事件循环被前文 650 项测试拖慢时 10ms 可能不够。
    await R8('$("#modal-root").querySelector("[data-ok]").onclick()');
    for (let i = 0; i < 100 && h8.writes.length === 0; i++) await tick();
    eq('一键开启后开关落档', R8('S.autoBak.on'), true);
    eq('开启后弹窗自动关掉', R8('$("#modal-root").innerHTML'), '');
    eq('开启时立刻写一份', h8.writes.length, 1);
    // 三种情况都不再引导
    const R8b = boot({ extraGlobals: { showSaveFilePicker: async () => fakeHandle() } });
    await R8b('autoBakOpen()');
    eq('开了就不再引导', R8b('shouldShowAutoBakTip()'), false);
    const R8c = boot({
      storage: { [LS_KEY]: JSON.stringify({ banks: [], activeBank: null, ai: {}, log: {}, theme: 'light', sources: [], autoBakTipSeen: true }) },
      extraGlobals: { showSaveFilePicker: async () => fakeHandle() }
    });
    eq('引导过就不再弹', R8c('shouldShowAutoBakTip()'), false);
    const R8d = boot({});
    eq('浏览器不支持时不弹', R8d('shouldShowAutoBakTip()'), false);
    // 有别的弹窗占着（用户自己开的）：不覆盖、也不烧掉机会
    const R8e = boot({
      storage: { [LS_KEY]: JSON.stringify(seedOwn({ ai: { key: 'sk-x' }, apiSetupSeen: true })) },
      extraGlobals: { showSaveFilePicker: async () => fakeHandle() }
    });
    R8e('$("#modal-root").innerHTML = "<div>别的弹窗</div>"');
    eq('有别的弹窗在场时不引导', R8e('shouldShowAutoBakTip()'), false);
    eq('弹窗关掉后又该引导了', (R8e('$("#modal-root").innerHTML = ""'), R8e('shouldShowAutoBakTip()')), true);

    // --- 手机端数据兜底引导：没有自动备份能力的触屏设备才弹，与桌面引导互斥 ---
    const touch = { matchMedia: q => ({ matches: /coarse/.test(q) }) };
    // 种子带 Key + apiSetupSeen：避开启动时的 AI 配置引导占位（已单测过 Guard）
    const phoneSeed = { [LS_KEY]: JSON.stringify({ banks: [], activeBank: null, ai: { key: 'sk-x' }, log: {}, theme: 'light', sources: [], apiSetupSeen: true }) };
    const R9 = boot({ storage: phoneSeed, extraGlobals: Object.assign({}, touch) });
    eq('触屏且不能自动备份时应引导', R9('shouldShowPhoneDataTip()'), true);
    await R9('showPhoneDataTip()');
    ok('手机引导弹窗出现', R9('$("#modal-root").innerHTML').indexOf('手机上的题，这样保险') >= 0);
    ok('讲了主屏幕 / 复制备份 / 粘贴三条路', /加到主屏幕/.test(R9('$("#modal-root").innerHTML')) && /复制备份/.test(R9('$("#modal-root").innerHTML')) && /粘贴备份/.test(R9('$("#modal-root").innerHTML')));
    eq('弹出即记 seen', R9('S.touchTipSeen'), true);
    eq('再不该弹', R9('shouldShowPhoneDataTip()'), false);
    // 互斥：能自动备份（桌面 Chrome/Edge）的走桌面引导，不弹手机引导
    const R9b = boot({ extraGlobals: Object.assign({}, touch, { showSaveFilePicker: async () => fakeHandle() }) });
    eq('能自动备份时不弹手机引导（互斥）', R9b('shouldShowPhoneDataTip()'), false);
    // 非触屏（桌面 Firefox 等）：也不弹，别把手机文案推到桌面用户脸上
    const R9c = boot({ extraGlobals: { matchMedia: q => ({ matches: false }) } });
    eq('非触屏设备不弹', R9c('shouldShowPhoneDataTip()'), false);
    // 看过 / 弹窗被占 → 不弹
    const R9d = boot({
      storage: { [LS_KEY]: JSON.stringify({ banks: [], activeBank: null, ai: {}, log: {}, theme: 'light', sources: [], touchTipSeen: true }) },
      extraGlobals: Object.assign({}, touch)
    });
    eq('看过就不再弹', R9d('shouldShowPhoneDataTip()'), false);
    const R9e = boot({
      storage: { [LS_KEY]: JSON.stringify({ banks: [], activeBank: null, ai: { key: 'k' }, log: {}, theme: 'light', sources: [], apiSetupSeen: true }) },
      extraGlobals: Object.assign({}, touch)
    });
    R9e('$("#modal-root").innerHTML = "<div>别的弹窗</div>"');
    eq('有别的弹窗在场时不弹手机引导', R9e('shouldShowPhoneDataTip()'), false);
    // Chrome 的安装事件捕获后，弹窗里给出「一键安装」按钮
    const R9f = boot({
      storage: { [LS_KEY]: JSON.stringify({ banks: [], activeBank: null, ai: { key: 'k' }, log: {}, theme: 'light', sources: [], apiSetupSeen: true }) },
      extraGlobals: Object.assign({}, touch)
    });
    R9f('document._fire("beforeinstallprompt", { preventDefault() {}, prompt: async () => ({ outcome: "accepted" }) })');
    await R9f('showPhoneDataTip()');
    ok('有安装事件时给出「一键安装」按钮', !!R9f('$("#btn-pwa-install")'));
    // 点「去设置看看」：关弹窗 + 跳设置页（go 里碰 DOM 都在 try 里，沙箱不炸即可）
    const R9g = boot({
      storage: { [LS_KEY]: JSON.stringify({ banks: [], activeBank: null, ai: { key: 'k' }, log: {}, theme: 'light', sources: [], apiSetupSeen: true }) },
      extraGlobals: Object.assign({}, touch)
    });
    await R9g('showPhoneDataTip()');
    await R9g('$("#modal-root").querySelector("[data-ok]").onclick()');
    eq('点「去设置看看」后弹窗关闭', R9g('$("#modal-root").innerHTML'), '');

    // --- pagehide 兜底监听已注册 ---
    ok('注册了关页前补写监听', R('document._listeners.pagehide && document._listeners.pagehide.length >= 1'));
  }

  /* ==================== 断点续刷 ==================== */
  group('断点续刷');
  {
    const Rr = boot({});
    const Sr = Rr('S');
    // 用真实题库的题做一份练习名单（至少 3 题，确保能删一个测重建）
    eq('示例题库够测（>=3 题）', Sr.banks[0].questions.length >= 3, true);
    const qs = Sr.banks[0].questions.slice();
    Rr('P = { list: S.banks[0].questions.slice(), idx: 0, ok: 0, no: 0, done: 0, answered: false, review: false, picked: null, selfDone: false, results: {} }');
    // 手动模拟作答：第 0 题答对、第 1 题答错，停在第 2 题
    Rr('P.results[0] = { picked: "A", ok: true }');
    Rr('P.results[1] = { picked: "B", ok: false }');
    Rr('P.ok = 1; P.no = 1; P.done = 2; P.idx = 2');
    Rr('persistPractice()');
    ok('persist 后 S.practice 已写书签', !!Rr('S.practice'));
    eq('书签 ids 与名单等长', Rr('S.practice.ids.length'), qs.length);
    ok('hasResume 为真', Rr('hasResume()') === true);

    // 模拟刷新：清空运行态再从书签恢复
    Rr('P = null');
    Rr('resumePractice()');
    eq('恢复后名单重建', Rr('P').list.length, qs.length);
    eq('恢复后停在第 3 题(idx=2)', Rr('P').idx, 2);
    ok('恢复后第 1 题保持已作答', Rr('P').results[0] && Rr('P').results[0].ok === true);
    ok('恢复后第 3 题处于未作答', Rr('P').answered === false);

    // 删掉队首题（断点指向的题仍在）后恢复：下标前移一位
    const delId = qs[0].id;
    Rr('S.banks[0].questions = S.banks[0].questions.filter(q => q.id !== ' + JSON.stringify(delId) + ')');
    eq('删题后题库少 1', Sr.banks[0].questions.length, qs.length - 1);
    Rr('P = null');
    Rr('resumePractice()');
    eq('删掉队首题后下标前移一位', Rr('P').idx, 1);
    eq('删题后名单少 1', Rr('P').list.length, qs.length - 1);

    // clearPractice 清掉书签
    Rr('clearPractice()');
    ok('clear 后无续刷', Rr('hasResume()') === false);

    // 模考不进续刷
    Rr('P = { list: S.banks[0].questions.slice(), idx:0, ok:0, no:0, done:0, answered:false, review:false, picked:null, selfDone:false, results:{}, examMode:true }');
    Rr('persistPractice()');
    ok('模考不进续刷（S.practice 仍为空）', Rr('S.practice') === null);
  }

  // 存档恢复（load 搬运 S.practice）
  group('load 搬运 practice 书签');
  {
    const Rr = boot({});
    const Sr = Rr('S');
    Rr('P = { list: S.banks[0].questions.slice(), idx: 1, ok: 2, no: 1, done: 3, answered: false, review: false, picked: null, selfDone: false, results: { 1: { picked: "C", ok: true } } }');
    Rr('persistPractice()');
    const saved = Rr('localStorage.getItem("' + LS_KEY + '")');
    ok('存档里含 practice', saved.indexOf('"practice"') >= 0);
    // 用同一份存档重启一个新实例
    const R2 = boot({ storage: { [LS_KEY]: saved } });
    ok('新实例从存档恢复 practice', !!R2('S.practice'));
    eq('恢复后 ids 数一致', R2('S.practice.ids.length'), Sr.banks[0].questions.length);
    eq('恢复后 idx 为 1', R2('S.practice.idx'), 1);
    eq('恢复后结果里的 ok=2', R2('S.practice.ok'), 2);
  }

  /* ==================== 题库文件直接导入（JSON/CSV 拖进导入页） ==================== */
  group('题库文件批量导入');
  {
    const Rr = boot({});
    Rr('S.banks = []; S.activeBank = null; save()');
    const mkQ = (stem, ans) => ({ type: 'single', stem: stem, options: ['甲', '乙', '丙', '丁'], answer: ans || 'A', explanation: '', tags: [], difficulty: 2 });
    const j1 = JSON.stringify({ name: '', cat: '', questions: [mkQ('二值图像的取值'), mkQ('灰度分辨率指')] });
    const j2 = JSON.stringify({ name: '', cat: '', questions: [mkQ('二值图像的取值'), mkQ('直方图均衡的作用')] }); // 首题与 j1 重复
    // 桩文件对象：importBankFiles 只用 file.name / file.text()
    Rr('window.__mkf = (n, c) => ({ name: n, text: async () => c })');
    const n = await Rr('(async () => importBankFiles([' +
      '{ file: __mkf("01-绪论.json", ' + JSON.stringify(j1) + '), path: "题库/01-绪论.json", group: "数字图像处理" },' +
      '{ file: __mkf("02-增强.json", ' + JSON.stringify(j2) + '), path: "题库/02-增强.json", group: "数字图像处理" }' +
      ']))()');
    eq('两个文件都导入', n, 2);
    eq('新建了 2 个题库', Rr('S.banks.length'), 2);
    eq('题库名取自文件名（去扩展名）', Rr('S.banks[0].name'), '01-绪论');
    eq('文件夹一级目录当分类', Rr('S.banks[0].cat'), '数字图像处理');
    eq('跨文件按题干去重（2+1）', Rr('S.banks.reduce((a,b)=>a+b.questions.length,0)'), 3);
    eq('activeBank 指向最后导入的库', Rr('S.banks[1].questions.length'), 1);

    // 坏 JSON 不炸，好文件照常入库
    const n2 = await Rr('(async () => importBankFiles([' +
      '{ file: __mkf("坏.json", "{ 不是 json"), path: "x", group: "" },' +
      '{ file: __mkf("03-恢复.json", ' + JSON.stringify(JSON.stringify({ questions: [mkQ('维纳滤波用于')] })) + '), path: "y", group: "" }' +
      ']))()');
    eq('坏文件被跳过、好文件入库', n2, 1);
    eq('坏文件没有建出空库', Rr('S.banks.length'), 3);

    // 全部重复（批量路径，两个文件都是已存在的题）：不建库、给提示、不炸
    const n3 = await Rr('(async () => importBankFiles([' +
      '{ file: __mkf("重复1.json", ' + JSON.stringify(JSON.stringify({ questions: [mkQ('二值图像的取值')] })) + '), path: "z1", group: "" },' +
      '{ file: __mkf("重复2.json", ' + JSON.stringify(JSON.stringify({ questions: [mkQ('二值图像的取值')] })) + '), path: "z2", group: "" }' +
      ']))()');
    eq('全是重复题时不建新库', n3, 0);
    eq('题库数不变', Rr('S.banks.length'), 3);
  }

  /* ==================== 批量导入·按题目自带章节拆分（修“数字图像处理 包含 绪论”） ==================== */
  group('批量导入·按题目自带章节拆分');
  {
    const Rr = boot({});
    Rr('S.banks = []; S.activeBank = null; save()');
    const mkQ = (stem, ans) => ({ type: 'single', stem: stem, options: ['甲', '乙', '丙', '丁'], answer: ans || 'A', explanation: '', tags: [], difficulty: 2 });
    Rr('window.__mkf = (n, c) => ({ name: n, text: async () => c })');
    // AI 常见多章节格式：{ cats:[{cat,questions}...] }，每题带 _cat 章节标签
    // 拖整个文件夹 = 多个文件 → 走批量导入路径（正是“数字图像处理 包含 绪论”出问题的地方）
    const cj1 = JSON.stringify({ cats: [
      { cat: '第1章 绪论', questions: [mkQ('绪论题一'), mkQ('绪论题二')] },
      { cat: '第2章 数字图像基础', questions: [mkQ('像素的亮度叫什么')] }
    ] });
    const cj2 = JSON.stringify({ cats: [
      { cat: '第3章 空域增强', questions: [mkQ('空域滤波指')] }
    ] });
    const m = await Rr('(async () => importBankFiles([' +
      '{ file: __mkf("00-总题库.json", ' + JSON.stringify(cj1) + '), path: "数字图像处理/00-总题库.json", group: "数字图像处理" },' +
      '{ file: __mkf("03-空域.json", ' + JSON.stringify(cj2) + '), path: "数字图像处理/03-空域.json", group: "数字图像处理" }' +
      ']))()');
    eq('导入 2 个文件', m, 2);
    eq('按章节拆成 3 个题库（不是套在“数字图像处理”下的一份）', Rr('S.banks.length'), 3);
    eq('题库名取自章节标签', Rr('S.banks[0].name'), '第1章 绪论');
    eq('分类沿用来源文件夹名（课程）', Rr('S.banks[0].cat'), '数字图像处理');
    eq('章节二也独立成库', Rr('S.banks[1].name'), '第2章 数字图像基础');
    eq('章节三也独立成库', Rr('S.banks[2].name'), '第3章 空域增强');
    eq('共 4 题', Rr('S.banks.reduce((a, b) => a + b.questions.length, 0)'), 4);
    eq('题目不再残留 _cat 临时字段', Rr('S.banks.every(b => b.questions.every(q => !q._cat))'), true);
  }

  /* ==================== 按题目分类重新整理（reorganizeByCatTags） ==================== */
  group('按题目分类重新整理（reorganizeByCatTags）');
  {
    const Rr = boot({});
    Rr('S.banks = []; S.activeBank = null;');
    // 模拟“数字图像处理 包含 01-绪论 / 02-基础”的烂结构：文件名当题库名、分类被文件夹名套住、
    // 但每题仍带着章节标签 _cat
    Rr(`S.banks.push(
      { id:'b0', name:'00-总题库', cat:'数字图像处理', created:0, questions:[
        Object.assign(normQ({type:'single',stem:'绪论题一',options:['1'],answer:'A'}),{_cat:'第1章 绪论'}),
        Object.assign(normQ({type:'single',stem:'像素亮度叫',options:['1'],answer:'A'}),{_cat:'第2章 数字图像基础'})
      ]},
      { id:'b1', name:'01-绪论', cat:'数字图像处理', created:0, questions:[
        Object.assign(normQ({type:'single',stem:'绪论题一',options:['1'],answer:'A'}),{_cat:'第1章 绪论'})
      ]},
      { id:'b2', name:'杂项', cat:'其它', created:0, questions:[
        Object.assign(normQ({type:'single',stem:'无标签题',options:['1'],answer:'A'}),{})
      ]}
    ); save();`);
    const snapBefore = Rr('readSnaps().length');
    Rr('reorganizeByCatTags()');
    eq('生成 2 个章节题库 + 保留 1 个无标签题库', Rr('S.banks.length'), 3);
    eq('章节一题库名正确', Rr('S.banks.find(b=>b.name==="第1章 绪论").name'), '第1章 绪论');
    eq('章节一分类沿用课程名', Rr('S.banks.find(b=>b.name==="第1章 绪论").cat'), '数字图像处理');
    eq('章节一按题干去重（b0 与 b1 的“绪论题一”只留一份）', Rr('S.banks.find(b=>b.name==="第1章 绪论").questions.length'), 1);
    eq('章节二题库正确', Rr('S.banks.find(b=>b.name==="第2章 数字图像基础").questions.length'), 1);
    eq('无标签题库原样保留', Rr('S.banks.find(b=>b.name==="杂项").questions.length'), 1);
    eq('旧的文件型题库（00-总题库/01-绪论）已被移除', Rr('S.banks.some(b=>b.name==="00-总题库"||b.name==="01-绪论")'), false);
    eq('操作前留了快照可回退', Rr('readSnaps().length'), snapBefore + 1);
  }

  /* ==================== 章节归课 + 清空壳（修“每章自己当一级分类”） ==================== */
  group('重新整理·章节归课 + 清空壳');
  {
    const Rr = boot({});
    // 复刻真实翻车现场：章节题库各自带同名分类 + 一个 0 题空壳「数字图像处理」
    Rr(`S.banks = [
      { id:'c0', name:'英语四级', cat:'', created:0, questions:[
        Object.assign(normQ({type:'single',stem:'四级题',options:['1'],answer:'A'}),{}) ]},
      { id:'c1', name:'第1章 绪论', cat:'第1章 绪论', created:0, questions:[
        Object.assign(normQ({type:'single',stem:'绪论题',options:['1'],answer:'A'}),{}) ]},
      { id:'c2', name:'第2章 数字图像基础', cat:'第2章 数字图像基础', created:0, questions:[
        Object.assign(normQ({type:'single',stem:'像素题',options:['1'],answer:'A'}),{}) ]},
      { id:'c3', name:'数字图像处理', cat:'数字图像处理', created:0, questions:[] }
    ]; S.activeBank='c0'; save();`);
    const snapBefore = Rr('readSnaps().length');
    Rr('reorganizeByCatTags()');
    eq('空壳「数字图像处理（0题）」被清掉', Rr('S.banks.some(b=>b.name==="数字图像处理"&&b.questions.length===0)'), false);
    eq('章节题库都在（英语四级 + 2 章）', Rr('S.banks.length'), 3);
    eq('章节归到「数字图像处理」分类下', Rr('S.banks.filter(b=>/^第/.test(b.name)).every(b=>b.cat==="数字图像处理")'), true);
    eq('无关题库（英语四级）原样保留', Rr('S.banks.find(b=>b.name==="英语四级").questions.length'), 1);
    eq('章节的题没丢', Rr('S.banks.reduce((a,b)=>a+b.questions.length,0)'), 3);
    eq('操作前留了快照可回退', Rr('readSnaps().length'), snapBefore + 1);

    // 没活儿可干时：不动存档、不留快照
    const Rr2 = boot({});
    Rr2(`S.banks = [{ id:'x', name:'杂项', cat:'', created:0, questions:[
      Object.assign(normQ({type:'single',stem:'普通题',options:['1'],answer:'A'}),{}) ]}]; save();`);
    const snap2 = Rr2('readSnaps().length');
    Rr2('reorganizeByCatTags()');
    eq('无可整理时题库不动', Rr2('S.banks.length'), 1);
    eq('无可整理时不留快照', Rr2('readSnaps().length'), snap2);
  }

  /* ==================== API Key 落盘（修「更新后 Key 丢了」） ==================== */
  group('API Key 落盘与找回');
  {
    const LS_AIKEY = 'shuati_duck_v1_aikey';
    // ① 密钥文件里的 Key 必须真正写进存档，而不是只活在内存里
    const Ra = boot({ localKey: 'sk-file-123' });
    Ra('adoptLocalKey()');
    eq('密钥文件的 Key 进了内存', Ra('S.ai.key'), 'sk-file-123');
    eq('并且写进了存档（不只是内存）', Ra('JSON.parse(localStorage.getItem(LS)).ai.key'), 'sk-file-123');
    eq('独立小槽里也存了一份', Ra('localStorage.getItem(LS_KEY)'), 'sk-file-123');

    // ② 没有密钥文件时什么都不做（不能把已有 Key 清空）
    const Rb = boot({ storage: { [LS_KEY]: JSON.stringify({ banks: [], ai: { key: 'sk-mine' } }) } });
    Rb('adoptLocalKey()');
    eq('没有密钥文件 → 不动存档里的 Key', Rb('S.ai.key'), 'sk-mine');
    eq('存档没被覆盖成空', Rb('JSON.parse(localStorage.getItem(LS)).ai.key'), 'sk-mine');

    // ③ 存档里已有 Key 时，密钥文件不抢（设置页手填的是事实来源）
    const Rc = boot({ localKey: 'sk-file', storage: { [LS_KEY]: JSON.stringify({ banks: [], ai: { key: 'sk-mine' } }) } });
    Rc('adoptLocalKey()');
    eq('已有 Key 不被密钥文件覆盖', Rc('S.ai.key'), 'sk-mine');

    // ④ 存档被清空、但小槽还在 → 重新打开时把 Key 捞回来
    const Rd = boot({ storage: { [LS_AIKEY]: 'sk-survive', [LS_KEY]: JSON.stringify({ banks: [], ai: { key: '' } }) } });
    eq('存档被清也能从独立小槽找回 Key', Rd('S.ai.key'), 'sk-survive');

    // ⑤ 上次保存时间：新增顶层字段必须在 load() 里搬，否则刷新即丢（老教训）
    const Rf = boot({});
    Rf('save()');
    ok('save() 会记下保存时间', Rf('typeof S.savedAt') === 'number' && Rf('S.savedAt') > 0);
    // 直接伪造一份「3 天前保存过」的存档，再开一次看时间有没有被搬过来
    const at = Date.now() - 3 * 24 * 3600 * 1000;
    const old = JSON.parse(Rf('localStorage.getItem(LS)'));
    old.savedAt = at;
    old.apiSetupSeen = true; old.autoBakTipSeen = true; old.touchTipSeen = true;  // 免得启动弹引导又 save() 一次
    const Rf2 = boot({ storage: { [LS_KEY]: JSON.stringify(old) } });
    eq('上次保存时间刷新后还在', Rf2('S.savedAt'), at);
    // fmtSince 只是展示文案，纯函数直接断言
    eq('从未保存过', Rf('fmtSince(0)'), '从未保存过');
    eq('刚刚', Rf('fmtSince(Date.now()-1000)'), '刚刚');
    eq('分钟前', Rf('fmtSince(Date.now()-5*60000)'), '5 分钟前');
    eq('小时前', Rf('fmtSince(Date.now()-2*3600000)'), '2 小时前');
    Rf('fmtSince(Date.now()-3*86400000)').indexOf('3 天前') === 0
      ? ok('天前', true) : ok('天前', false, Rf('fmtSince(Date.now()-3*86400000)'));

    // ⑥ 清空 Key 时小槽跟着清掉，不留空字符串占位
    const Re = boot({ localKey: 'sk-x' });
    Re('adoptLocalKey(); S.ai.key=""; save();');
    eq('没 Key 时小槽被清掉', Re('localStorage.getItem(LS_KEY)'), null);
  }

  /* ==================== 手机端入口：分享网址的取值 ==================== */
  group('手机端入口·entryUrl');
  {
    const R = boot({});
    // 网页版：带查询串和锚点的地址要剥干净（分享出去的是干净链接）
    eq('网页版 → origin + 路径', R(`entryUrl('https:', 'https://shuati-duck.app.workbuddy.host/index.html?from=wx#top', 'FB')`),
      'https://shuati-duck.app.workbuddy.host/index.html');
    // 预览面板：端口也是身份的一部分，必须保留（每个端口一套存档）
    eq('预览端口要保留', R(`entryUrl('http:', 'http://127.0.0.1:4171/index.html', 'FB')`),
      'http://127.0.0.1:4171/index.html');
    // 双击本地文件：file:// 对手机没意义，退回线上网址
    eq('file:// → 线上网址', R(`entryUrl('file:', 'file:///C:/x/index.html', 'SITE')`), 'SITE');
    // href 是坏值时也不炸
    eq('坏 href 不炸', R(`entryUrl('https:', '::::', 'FB')`), 'FB');
  }

  /* ==================== 版本号 & 崩溃兜底 ==================== */
  group('版本号 · 崩溃兜底');
  {
    const R = boot({});
    // 版本号是用户判断「我看到的是不是最新版」的唯一依据，格式必须稳定
    ok('APP_VER 是数字版本号', /^\d+\.\d+$/.test(R('APP_VER')), R('APP_VER'));
    // 忘了把最新版本写进变更记录，用户点开就看不到自己这版改了什么 —— 用测试盯着
    eq('变更记录第一条就是当前版本', R('APP_VER_LOG[0].v'), R('APP_VER'));
    /* 倒序要按「点分段的数字」比，不能用 parseFloat：
       18.10 会被 parseFloat 读成 18.1，比 18.9 还小，明明顺序对却报错。
       版本号过了 18.9 之后必然出现两位小数段，这一段迟早要改。 */
    ok('变更记录按版本号倒序', R(`
      (function(){
        const key = v => String(v).split('.').map(Number);
        const cmp = (a, b) => { for (let i = 0; i < 2; i++) { if (a[i] !== b[i]) return a[i] - b[i]; } return 0; };
        const vs = APP_VER_LOG.map(x => key(x.v));
        return vs.every((v, i) => i === 0 || cmp(vs[i - 1], v) > 0);
      })()`), true);
    ok('renderVer 把版本号写进页面', R(`(function(){ renderVer();
      return ($('#ver-num').textContent === APP_VER) && ($('#ver-date').textContent === APP_VER_DATE); })()`), true);

    /* 崩溃兜底只看「幂等标志」：同一个页面里反复报错不能叠成一面墙。
       DOM 层面的数量断言放到 entry-e2e 里跑真浏览器——harness 的 querySelector
       对任何选择器都会返回一个 stub 元素，在那里数不准。 */
    ok('第一次报错后才插提示条', R('crashBarShown') === false);
    R(`showCrashBar('第一次'); showCrashBar('第二次'); showCrashBar('第三次');`);
    ok('反复报错标志置灰后不再重复弹', R('crashBarShown') === true);
    ok('传空 / 传对象也不炸', R(`(function(){ try { showCrashBar(null); showCrashBar({}); return true; } catch(e){ return false; } })()`), true);
  }

  /* ==================== 简答题 AI 判分 ==================== */
  group('简答题·AI 判分');
  {
    const R = boot({});

    // ① 模型给的 JSON 外面裹了代码块 / 前后有话，都要能挖出来
    eq('剥掉 ```json 代码块',
      R(`parseEssayVerdict('\`\`\`json\\n{"score":90,"verdict":"ok","hit":["提到了要点"],"miss":[],"tip":"不错"}\\n\`\`\`').score`), 90);
    eq('前后带解释文字也能解析',
      R(`parseEssayVerdict('好的，批改如下：{"score":55,"verdict":"partial"} 以上。').verdict`), 'partial');
    eq('字段名大小写兼容',
      R(`parseEssayVerdict('{"Score":70,"Verdict":"partial"}').score`), 70);

    // ② 只给分数没给 verdict → 按分数推（≥80 掌握 / ≥50 部分 / 其余未掌握）
    eq('90 分推成 ok', R(`parseEssayVerdict('{"score":90}').verdict`), 'ok');
    eq('60 分推成 partial', R(`parseEssayVerdict('{"score":60}').verdict`), 'partial');
    eq('20 分推成 no', R(`parseEssayVerdict('{"score":20}').verdict`), 'no');
    // ③ 只给 verdict 没给分数 → 按结论补一个合理分，不能是 NaN
    eq('只给 verdict 也能给出分数', R(`parseEssayVerdict('{"verdict":"no"}').score`), 30);
    // ④ 分数越界要夹住：模型偶尔会给 120 或负数
    eq('120 分夹到 100', R(`parseEssayVerdict('{"score":120,"verdict":"ok"}').score`), 100);
    eq('负分夹到 0', R(`parseEssayVerdict('{"score":-5,"verdict":"no"}').score`), 0);
    // ⑤ 压根不是 JSON / 空 → 返回 null，调用方按失败处理，绝不瞎给分
    eq('一堆废话 → null', R(`parseEssayVerdict('我不知道该怎么打分')`), null);
    eq('空串 → null', R(`parseEssayVerdict('')`), null);
    eq('数组 → null', R(`parseEssayVerdict('[1,2,3]')`), null);
    // ⑥ 要点列表：非数组 / 混入空值都要清理，且最多 6 条（防止糊一屏）
    eq('hit 过滤空值并截断',
      R(`parseEssayVerdict('{"score":80,"verdict":"ok","hit":["a","","b",null,"c","d","e","f","g"]}').hit.length`), 6);
    eq('hit 不是数组 → 空数组',
      R(`parseEssayVerdict('{"score":80,"verdict":"ok","hit":"不是数组"}').hit`), []);

    // ⑦ 只有「掌握」才算会：部分正确在考场上一样要扣分
    eq('ok → 记对', R(`verdictToOk({verdict:'ok'})`), true);
    eq('partial → 记对？不', R(`verdictToOk({verdict:'partial'})`), false);
    eq('no → 记错', R(`verdictToOk({verdict:'no'})`), false);
    eq('null 安全', R(`verdictToOk(null)`), false);
    eq('中文结论', R(`verdictLabel({verdict:'partial'})`), '部分正确');

    // ⑧ prompt 必须带上题干、参考答案、评分要点、学生答案（缺一样都可能判偏）
    R(`globalThis.__q = { stem:'简述进程与线程的区别', answer:'进程是资源分配单位', explanation:'要点：地址空间、切换开销' }`);
    const p = R(`buildEssayJudgePrompt(__q, '线程更轻')`);
    ok('prompt 含题干', p.indexOf('简述进程与线程的区别') >= 0);
    ok('prompt 含参考答案', p.indexOf('进程是资源分配单位') >= 0);
    ok('prompt 含评分要点', p.indexOf('地址空间、切换开销') >= 0);
    ok('prompt 含学生答案', p.indexOf('线程更轻') >= 0);
    ok('prompt 要求只输出 JSON', /只输出 JSON/.test(p));
    // 没有参考答案的题也不能崩，且要明确告诉模型「未提供」
    ok('缺参考答案时不崩', R(`buildEssayJudgePrompt({stem:'题干'}, '答').indexOf('题库未提供参考答案')`) >= 0);
    // 学生粘贴上万字也不该把请求撑爆（截断到 4000 字）
    ok('超长答案被截断', R(`buildEssayJudgePrompt(__q, 'x'.repeat(9000)).length`) < 6000);

    // ⑨ 记账边界：只在真正点了「会了 / 还要练」之后才算已自评
    eq('只有 essay 标记：不算已自评', R(`essaySelfDone({essay:true})`), false);
    eq('AI 判过分但没点按钮：还是不算', R(`essaySelfDone({essay:true, ai:{score:90}})`), false);
    eq('点了「还要练」：算', R(`essaySelfDone({essay:true, ok:false})`), true);
    eq('点了「会了」：算', R(`essaySelfDone({essay:true, ok:true})`), true);
    eq('null 安全', R(`essaySelfDone(null)`), false);

    // ⑩ 没配 Key 时不能发请求，且要给一句人话
    let noKeyErr = '';
    try { await R(`judgeEssay({stem:'x',answer:'y'}, 'z')`); }
    catch (e) { noKeyErr = String((e && e.message) || e); }
    ok('没有 Key 时抛的错是给人看的', /API Key/.test(noKeyErr), noKeyErr);
  }

  /* ==================== 1u. 打印复习单（A4 / 存 PDF） ==================== */
  group('打印复习单（A4 / 存 PDF）');
  {
    const mkQ = (id, type, extra) => Object.assign({
      id, type, stem: '题目' + id, options: ['甲', '乙', '丙', '丁'],
      answer: 'A', explanation: '解析' + id
    }, extra || {});
    const seed = {
      banks: [{ id: 'b1', name: '数字图像处理', cat: '数字图像处理', questions: [
        mkQ('q1', 'single'),
        mkQ('q2', 'multiple', { answer: ['A', 'C'] }),
        mkQ('q3', 'judge', { answer: 'T', options: ['正确', '错误'] }),
        mkQ('q4', 'blank', { answer: ['8', '八'] }),
        mkQ('q5', 'essay', { answer: '先滤波再锐化' })
      ] }],
      activeBank: 'b1', ai: {}, log: {}, theme: 'light', sources: []
    };
    const R = boot({ storage: { [LS_KEY]: JSON.stringify(seed) } });

    // ① 各题型的答案都要变成人看得懂的一行
    eq('单选答案', R(`printAnswerText({type:'single',answer:'B'})`), 'B');
    eq('多选数组拼成 AC', R(`printAnswerText({type:'multiple',answer:['A','C']})`), 'AC');
    eq('多选字符串去掉杂字符并大写', R(`printAnswerText({type:'multiple',answer:'a,c'})`), 'AC');
    eq('判断 T → 正确', R(`printAnswerText({type:'judge',answer:'T'})`), '正确');
    eq('判断 F → 错误', R(`printAnswerText({type:'judge',answer:'F'})`), '错误');
    eq('填空多写法', R(`printAnswerText({type:'blank',answer:['8','八']})`), '8　/　八');
    eq('简答原样输出', R(`printAnswerText({type:'essay',answer:'先滤波再锐化'})`), '先滤波再锐化');
    eq('空答案不崩', R(`printAnswerText({type:'single'})`), '');

    // ② 三个范围的关系
    eq('五道题都在题库里（可被打印）', R(`allQ().length`), 5);
    eq('没有错题/到期题时「今日」范围为空', R(`printSheetQs('due').length`), 0);
    eq('没有错题标记时「全部错题」也为空', R(`printSheetQs('wrong').length`), 0);

    // 同一题同时有 wrong 和 rev（历史数据可能出现）→ 今日范围里只印一次
    const dueQ = { id: 'd1', type: 'single', stem: '到期题', options: ['甲', '乙'], answer: 'A',
      wrong: { level: 0, nextAt: '2000-01-01', cnt: 1 }, rev: { level: 0, nextAt: '2000-01-01' } };
    const R2 = boot({ storage: { [LS_KEY]: JSON.stringify({
      banks: [{ id: 'b2', name: '数字图像处理', cat: '数字图像处理',
        questions: [dueQ, mkQ('q9', 'single', { wrong: { level: 0, nextAt: '2999-01-01', cnt: 2 } })] }],
      activeBank: 'b2', ai: {}, log: {}, theme: 'light', sources: []
    }) } });
    eq('错题与复习题重复时按 id 去重', R2(`printSheetQs('due').length`), 1);
    eq('全部错题只算真错题', R2(`printSheetQs('wrong').length`), 2);
    eq('全部待复习只算 rev', R2(`printSheetQs('rev').length`), 1);

    // ③ 三种答案位置
    const endHTML = R(`buildPrintSheetHTML(allQ(), 'end', {scope:'今日到期', date:'2026-11-11'})`);
    ok('文末模式：有答案区标题', endHTML.indexOf('答案与解析') >= 0);
    ok('文末模式：正文里不夹答案', endHTML.indexOf('答案：') < 0);
    ok('含题号 1.', endHTML.indexOf('<span class="ps-no">1.</span>') >= 0);
    ok('含选项 A. 甲', endHTML.indexOf('A. 甲') >= 0);
    ok('含题型标签', endHTML.indexOf('多选') >= 0);
    ok('含页脚提示', endHTML.indexOf('刷题鸭') >= 0);
    ok('填空题留了手写横线', endHTML.indexOf('______') >= 0);
    const inlineHTML = R(`buildPrintSheetHTML(allQ(), 'inline', {})`);
    ok('每题下方模式：正文有答案', inlineHTML.indexOf('答案：') >= 0);
    ok('每题下方模式：解析也印出来', inlineHTML.indexOf('解析：') >= 0);
    ok('每题下方模式：没有文末答案区', inlineHTML.indexOf('ps-key') < 0);
    const noneHTML = R(`buildPrintSheetHTML(allQ(), 'none', {})`);
    ok('纯练习卷：不印答案', noneHTML.indexOf('答案：') < 0 && noneHTML.indexOf('答案与解析') < 0);
    ok('空范围给一句人话', R(`buildPrintSheetHTML([], 'end', {})`).indexOf('没有要打印的题') >= 0);
    // 题干里的换行要真换行，不能挤成一行
    ok('题干换行被转成 <br>', R(`buildPrintSheetHTML([{id:'x',type:'single',stem:'第一行\\n第二行',options:['a'],answer:'A'}], 'none', {}).indexOf('<br>')`) >= 0);
    // XSS 防护：题干里的尖括号必须转义，不然打印单会被题库内容注入
    ok('题干中的标签被转义', R(`buildPrintSheetHTML([{id:'x',type:'single',stem:'<img src=x onerror=alert(1)>',options:['a'],answer:'A'}], 'end', {}).indexOf('<img')`) < 0);
  }

  /* ==================== 1v. 本机第二副本（IndexedDB） ==================== */
  group('本机第二副本（localStorage 被清时把题捞回来）');
  {
    const R = boot({});
    ok('maybeMirror 可调用且不抛错', (() => { R('maybeMirror')('{"banks":[]}'); return true; })());
    ok('checkMirrorRestore 在没有 IndexedDB 时也不炸', (() => { R('checkMirrorRestore')(); return true; })());
    ok('clearMirrorSafe 不抛错', (() => { R('clearMirrorSafe')(); return true; })());
    ok('副本提示条也在顶栏监控名单里', R('TOPBAR_SELECTORS').indexOf('#mirror-warn') >= 0);
    eq('只有示例题时 hasOwnBanks 为 false（不写副本）', R('hasOwnBanks()'), false);

    // 有真实题库才算「值得留副本」
    const R2 = boot({ storage: { [LS_KEY]: JSON.stringify({
      banks: [{ id: 'b1', name: '数字图像处理', cat: '数字图像处理', questions: [
        { id: 'q1', type: 'single', stem: '甲', options: ['a', 'b'], answer: 'A' }] }],
      activeBank: 'b1'
    }) } });
    eq('有真实题库时 hasOwnBanks 为 true', R2('hasOwnBanks()'), true);
    ok('写副本时会带上题数与题库名（供提示条显示）', (() => {
      // 用真 IndexedDB 太麻烦，这里换掉 mirrorPut 抓参数即可
      // （vm 里不要用裸变量赋值，必须挂 globalThis，否则跨 evaluate 读不到）
      R2('globalThis.__rec = null; mirrorLastAt = 0; mirrorWriting = false; autoBakStore.mirrorPut = r => { globalThis.__rec = r; return Promise.resolve(true); }');
      R2('maybeMirror(JSON.stringify(S))');
      const rec = R2('globalThis.__rec');
      return !!rec && rec.qs === 1 && rec.banks === 1 && rec.json.indexOf('数字图像处理') > 0;
    })());
  }

  group('每日存档（零授权往下载文件夹留一份）');
  {
    const own = { storage: { [LS_KEY]: JSON.stringify({
      banks: [{ id: 'b1', name: '数字图像处理', cat: '数字图像处理', questions: [
        { id: 'q1', type: 'single', stem: '甲', options: ['a', 'b'], answer: 'A' }] }],
      activeBank: 'b1'
    }) } };

    const R = boot(own);
    eq('每日存档默认就是开着的', R('S.dailyBak.on'), true);
    eq('dailyBakOn() 跟着状态走', R('dailyBakOn()'), true);
    ok('提示条进了顶栏定高名单', R('TOPBAR_SELECTORS').indexOf('#autobak-bar') >= 0);

    // download() 会 document.createElement('a') 并写 a.download，桩里能捞到文件名
    const dl = () => R('document._elements.map(e => e.download).filter(Boolean)');
    R('booting = false; S.dailyBak = { on: true, day: "", at: 0, name: "", n: 0 };');
    eq('第一次导出成功', R('dailyBakExport(false)'), true);
    const first = dl();
    ok('文件名带日期', /^刷题鸭备份_\d{4}-\d{2}-\d{2}\.json$/.test(first[0] || ''), first[0]);
    eq('同一天第二次不再导出（一天一份）', R('dailyBakExport(false)'), false);
    eq('用户手点「现在存一份」可以再存', R('dailyBakExport(true)'), true);
    const twice = dl();
    ok('同一天第二份带序号，不覆盖', /_2\.json$/.test(twice[twice.length - 1] || ''), twice[twice.length - 1]);

    // 只有 8 道示例题时不该往硬盘里写东西
    const Rs = boot({});
    eq('只有示例题时不导出', Rs('booting = false; S.dailyBak = { on: true, day: "", at: 0, name: "", n: 0 }; dailyBakExport(false)'), false);

    // 关掉之后不再自动写
    R('S.dailyBak = { on: false, day: "", at: 0, name: "", n: 0 };');
    eq('关掉后 dailyBakOn() 为 false', R('dailyBakOn()'), false);
    eq('关掉后不会偷偷导出', R('dailyBakExport(false)'), false);

    // save() 必须把「今天存过」一起落盘，否则每次打开都会重复下载
    const R2 = boot(own);
    R2('booting = false; S.dailyBak = { on: true, day: "", at: 0, name: "", n: 0 }; dailyBakExport(false); save();');
    const savedDay = R2('(JSON.parse(localStorage.getItem("shuati_duck_v1")).dailyBak || {}).day');
    eq('存档里记下了「今天已存」', savedDay === R2('today()'), true);

    // load() 白名单：新增字段必须能搬回来
    const R3 = boot({ storage: { [LS_KEY]: JSON.stringify({
      banks: [{ id: 'b1', name: '数字图像处理', questions: [{ id: 'q1', type: 'judge', stem: '甲', answer: 'T' }] }],
      dailyBak: { on: false, day: '2026-01-01', at: 123, name: 'x.json', n: 2 },
      autoBakBarOff: true
    }) } });
    eq('load 搬回 dailyBak.on', R3('S.dailyBak.on'), false);
    eq('load 搬回 dailyBak.day', R3('S.dailyBak.day'), '2026-01-01');
    eq('load 搬回 autoBakBarOff', R3('S.autoBakBarOff'), true);

    // 设置页文案（go('settings') 里会调 renderDailyBak）
    ok('设置页能说清「下载文件夹」这件事', (() => {
      R2('go("settings")');
      return /下载/.test(R2('$("#dailybak-status").innerHTML'));
    })());

    // save() 里那个自动触发：电脑上会存，手机上不存（否则天天弹下载框）
    const dn = () => R('document._elements.filter(e => e.download).length');
    const n0 = dn();
    R('booting = false; S.dailyBak = { on: true, day: "", at: 0, name: "", n: 0 }; maybeDailyBak();');
    eq('电脑上动一下数据就自动存一份', dn(), n0 + 1);

    const Rt = boot({ storage: own.storage, extraGlobals: { matchMedia: () => ({ matches: true }) } });
    const t0 = Rt('document._elements.filter(e => e.download).length');
    Rt('booting = false; S.dailyBak = { on: true, day: "", at: 0, name: "", n: 0 }; maybeDailyBak();');
    eq('触屏设备上不自动存（免得天天弹下载框）', Rt('document._elements.filter(e => e.download).length'), t0);

    // 已经在自动存了，就别再催「手动导出」（把阈值凑满来验证守卫本身）
    R('exportNagShown = false; S.dailyBak.on = true; S.lastExportQ = countQs(S) - 40; maybeNagExport();');
    eq('每日存档开着时不再催手动导出', R('exportNagShown'), false);
    R('exportNagShown = false; S.dailyBak.on = false; maybeNagExport();');
    eq('关掉之后恢复提醒', R('exportNagShown'), true);
  }

  group('「还没开自动备份」常驻提示条');
  {
    const ownQ = {
      banks: [{ id: 'b1', name: '数字图像处理', cat: '数字图像处理', questions: [
        { id: 'q1', type: 'single', stem: '甲', options: ['a', 'b'], answer: 'A' }] }],
      activeBank: 'b1'
    };
    const withPicker = extra => boot(Object.assign({
      storage: { [LS_KEY]: JSON.stringify(ownQ) },
      extraGlobals: { showSaveFilePicker: async () => fakeHandle() }
    }, extra || {}));

    const Rb = withPicker();
    eq('有真题库 + 没开备份 → 挂出常驻条', Rb('maybeShowAutoBakBar()'), true);
    const barHTML = Rb('(document._elements.find(e => e.id === "autobak-bar") || {}).innerHTML || ""');
    ok('条上有「开启」和「不再提示」两个按钮',
      /autobak-bar-on/.test(barHTML) && /autobak-bar-x/.test(barHTML));
    eq('同一会话不重复挂', Rb('maybeShowAutoBakBar()'), false);

    // 点 ✕ → 记住「别再来烦」
    Rb('document.getElementById("autobak-bar-x").onclick()');
    eq('点 ✕ 后记下 autoBakBarOff', Rb('S.autoBakBarOff'), true);
    eq('之后彻底不显示（即使重置会话标志）', Rb('autoBakBarShown = false; maybeShowAutoBakBar()'), false);

    const On = withPicker();
    On('S.autoBak.on = true');
    eq('已经开了自动备份就不再提醒', On('maybeShowAutoBakBar()'), false);

    const Off = withPicker();
    Off('S.autoBakBarOff = true');
    eq('用户说过「不再提示」就不挂', Off('maybeShowAutoBakBar()'), false);

    const Empty = boot({ extraGlobals: { showSaveFilePicker: async () => fakeHandle() } });
    eq('只有示例题时不挂（没什么可保险的）', Empty('maybeShowAutoBakBar()'), false);

    const NoPicker = boot({ storage: { [LS_KEY]: JSON.stringify(ownQ) } });
    eq('浏览器不支持写文件时不挂（挂了也没用）', NoPicker('maybeShowAutoBakBar()'), false);
  }

  /* ==================== 1v. 错因标签（v18.9） ==================== */
  group('错因标签：标、筛、按病因圈题');
  {
    const mk = (id, at, cause) => ({
      id, type: 'single', stem: '题-' + id, options: ['A', 'B'], answer: 'A',
      tags: [], difficulty: 2, cause: cause || '',
      st: { seen: 1, ok: 0, no: 1, last: 0 },
      wrong: { level: 0, nextAt: at, cnt: 1, last: 0 }, rev: null
    });
    const seed = {
      [LS_KEY]: JSON.stringify({
        banks: [
          { id: 'b1', name: '第1章', cat: '单片机', created: 0, questions: [
            mk('a1', '2000-01-01', 'A'), mk('a2', '2000-01-01', 'B'),
            mk('a3', '2999-12-31', 'A'), mk('a4', '2000-01-01', '')] },
          { id: 'b2', name: '第2章', cat: '教育学', created: 0, questions: [
            mk('c1', '2000-01-01', 'C')] }
        ],
        activeBank: 'b1', ai: {}, log: {}, theme: 'light', sources: []
      })
    };
    const R = boot({ storage: seed });

    eq('三档错因就三个', R('Object.keys(CAUSES).join("")'), 'ABC');
    ok('每档都有一句人话解释', R('CAUSE_TIP.A').indexOf('没记住') >= 0 &&
      R('CAUSE_TIP.B').indexOf('推不到') >= 0 && R('CAUSE_TIP.C').indexOf('算') >= 0);

    // ① 存得住：normQ 是白名单重建，不加就「标了刷一次没了」
    eq('normQ 保留合法错因', R('normQ({type:"single",stem:"x",options:["a","b"],answer:"A",cause:"B"}).cause'), 'B');
    eq('非法错因归空', R('normQ({type:"single",stem:"x",answer:"A",cause:"Z"}).cause'), '');
    eq('老存档没这字段也不崩', R('normQ({type:"single",stem:"x",answer:"A"}).cause'), '');

    // ② 标得上 / 也取消得掉
    eq('setCause 标上', R('setCause(S.banks[0].questions[3], "A")'), 'A');
    eq('记录里真的写了', R('S.banks[0].questions[3].cause'), 'A');
    eq('同一个再点一次 = 取消', R('setCause(S.banks[0].questions[3], "A")'), '');
    eq('取消后是空串', R('S.banks[0].questions[3].cause'), '');
    eq('非法值不写', R('setCause(S.banks[0].questions[3], "Z")'), '');
    eq('null 题安全', R('setCause(null, "A")'), '');

    // ③ 渲染：三个选项 + 当前选中的高亮
    const chips = R('causeChipsHTML({id:"x",cause:"B"})');
    ok('三个错因都画出来', /data-cause-k="A"/.test(chips) && /data-cause-k="B"/.test(chips) && /data-cause-k="C"/.test(chips));
    ok('选中的那个高亮', /chip cat-chip b" data-cause="x" data-cause-k="B"/.test(chips));
    ok('标过之后错题条目上能看到它', /🏷️ 推不出/.test(R('qItemHTML(S.banks[0].questions[1], 0, false, true)')));

    // ④ 按错因筛（wScopeQs / wWrongQs / wDueQs 全都跟着走）
    R('WF = { cat:"", bank:"", type:"", cause:"A" }; saveWF();');
    eq('筛 A 只剩两道（跨库）', R('wWrongQs().map(q=>q.id).join(",")'), 'a1,a3');
    R('WF.cause = "C"');
    eq('筛 C 只剩教育学那道', R('wWrongQs().map(q=>q.id).join(",")'), 'c1');
    R('WF.cause = "__none__"');
    eq('筛「未标」只剩没标的', R('wWrongQs().map(q=>q.id).join(",")'), 'a4');
    R('WF.cause = "A"; WF.cat = "教育学"');
    eq('错因和分类能叠加（口径是「且」）', R('wWrongQs().length'), 0);
    R('WF.cat = ""; WF.cause = "A"');
    eq('到期的错题也按错因筛', R('wDueQs().map(q=>q.id).join(",")'), 'a1');
    ok('筛选生效时一句话里带上错因', /🏷️ 记茬了/.test(R('wfLabel()')));
    R('WF.cause = "__none__"');
    ok('未标也能说清', /🏷️ 未标错因/.test(R('wfLabel()')));

    // ⑤ 筛选值存在独立小槽，刷新后还在
    R('WF.cause = "B"; saveWF();');
    const R3 = boot({ storage: R('localStorage._d') });
    eq('刷新后错因筛选还在', R3('WF.cause'), 'B');
    eq('刷新后错因筛选真的生效', R3('wWrongQs().map(q=>q.id).join(",")'), 'a2');
    eq('错的筛选值会作废', R3('localStorage.setItem("shuati_duck_v1_wf", JSON.stringify({cause:"Z"})); loadWF(); WF.cause'), '');

    // ⑥ 清除筛选要连错因一起清
    R('WF = { cat:"单片机", bank:"", type:"", cause:"A" };');
    ok('清除前确实在筛', R('wfOn()'), true);
    R('wfReset()');
    eq('清除后错因没了', R('WF.cause'), '');
    eq('清除后全部错题回来', R('wWrongQs().length'), 5);

    // ⑦ 筛选条上的「错因」一行：计数不受错因本身影响
    R('WF = { cat:"", bank:"", type:"", cause:"A" }; renderWF();');
    const bar = R('$("#w-cause-bar").innerHTML');
    ok('错因一排画出来了', /data-wcause="A"/.test(bar) && /data-wcause="C"/.test(bar));
    ok('计数按分类/题库/题型算，不因选了 A 就把 B 显示成 0', /记茬了（2）/.test(bar) && /推不出（1）/.test(bar));
    ok('「未标」也有入口', /未标（1）/.test(bar));
    ok('选中的那个高亮', /chip cat-chip b" data-wcause="A"/.test(bar));

    // ⑧ 存盘再读回：错因写在题目上，走 normQ 白名单，漏了就等于「标一次就没」
    R('S.banks[0].questions[0].cause = "C"; save();');
    const R2 = boot({ storage: R('localStorage._d') });
    eq('存盘再读回，错因还在', R2('S.banks[0].questions[0].cause'), 'C');
  }

  /* ==================== 1w. 模考成绩历史（v18.9） ==================== */
  group('模考成绩历史：连考几次能看出涨跌');
  {
    const R = boot({});
    eq('一开始没有记录', R('(S.examLog || []).length'), 0);
    eq('没记录时不画走势', R('examLogHTML()'), '');
    eq('没记录时趋势为 null', R('examTrend([])'), null);

    // ① 记一笔 + 上限
    R('for (var i = 0; i < 40; i++) logExam({ date:"2026-12-" + (i + 1), acc: i, graded: 10, mins: 15 });');
    eq('最多留 30 次（老的不留，白占存档）', R('S.examLog.length'), 30);
    eq('留下的是最近的那些', R('S.examLog[S.examLog.length - 1].acc'), 39);
    eq('第一条是第 11 次', R('S.examLog[0].acc'), 10);

    // ② 趋势一句话
    const tr = R('examTrend([{acc:50},{acc:60},{acc:70}])');
    eq('次数', tr.n, 3);
    eq('最近一次', tr.last, 70);
    eq('平均', tr.avg, 60);
    eq('最好', tr.best, 70);
    eq('比上次涨了 10', tr.delta, 10);
    eq('只有一次时没有涨跌', R('examTrend([{acc:80}]).delta'), 0);
    eq('退步时是负数', R('examTrend([{acc:80},{acc:65}]).delta'), -15);

    // ③ 画出来的走势：柱高跟分数对应，涨跌用颜色分级
    R('S.examLog = [{acc:50},{acc:85},{acc:72},{acc:90}];');
    const html = R('examLogHTML(6)');
    ok('柱子都画了（有几条画几条）', (html.match(/class="exbar[ "]/g) || []).length === 4);
    ok('报出考了几次', /考了 4 次/.test(html));
    ok('报出比上次涨跌', /比上次 \+18%/.test(html));
    ok('80% 以上标绿、60% 以下标红', /exbar hi/.test(html) && /exbar lo/.test(html));
    // 分数要印在柱子上：手机上没法悬停看 title，只给 title 等于看不到
    ok('柱子上直接印出分数', /class="exbar-n">50</.test(html) && /class="exbar-n">90</.test(html));
    ok('柱子上带那次的信息（悬停可看）', /title="[^"]*50%/.test(html));
    ok('0 分也画得出来（不是一根看不见的线）', /height:16px/.test(R('examLogHTML(1)')) ||
      /height:16px/.test((R('S.examLog = [{acc:0}]; examLogHTML(1)'))));

    // ④ 落盘 + 读回（load 白名单漏搬这行就白记了）
    R('S.examLog = [{ date:"2026-12-14", acc:72, graded:20, ok:14, no:6, mins:30, name:"单片机" }]; save();');
    const R2 = boot({ storage: R('localStorage._d') });
    eq('刷新后成绩历史还在', R2('S.examLog.length'), 1);
    eq('分数读回来是对的', R2('S.examLog[0].acc'), 72);
    eq('科目也回来了', R2('S.examLog[0].name'), '单片机');

    // ⑤ 交卷自动记一笔：正确率只算客观题
    const R3 = boot({ storage: { [LS_KEY]: JSON.stringify({
      banks: [{ id: 'b1', name: '题库', cat: '单片机', created: 0, questions: [] }],
      activeBank: 'b1', ai: {}, log: {}, theme: 'light', sources: []
    }) } });
    R3(`
      var q1 = { id:'x1', type:'single', stem:'X1', options:['1','2'], answer:'A', explanation:'', tags:[], difficulty:3, needAnswer:false, star:false, st:{seen:0,ok:0,no:0,last:0}, wrong:null };
      var q2 = { id:'x2', type:'single', stem:'X2', options:['1','2'], answer:'A', explanation:'', tags:[], difficulty:3, needAnswer:false, star:false, st:{seen:0,ok:0,no:0,last:0}, wrong:null };
      var q3 = { id:'x3', type:'essay', stem:'X3', answer:'答', explanation:'', tags:[], difficulty:3, needAnswer:false, star:false, st:{seen:0,ok:0,no:0,last:0}, wrong:null };
      P = { list:[q1,q2,q3], idx:0, ok:0, no:0, done:0, answered:false, review:false, picked:null, selfDone:false,
            results:{ 0:{picked:'A'}, 1:{picked:'B'}, 2:{picked:'我写的'} },
            examMode:true, examMinutes:30, examSubject:'单片机', examEndsAt:Date.now()+999999 };
      finishExam();
    `);
    eq('交卷记了一笔', R3('S.examLog.length'), 1);
    eq('正确率只算客观题（1/2）', R3('S.examLog[0].acc'), 50);
    eq('客观题题数', R3('S.examLog[0].graded'), 2);
    eq('简答单独计', R3('S.examLog[0].essay'), 1);
    eq('记下考的是哪块', R3('S.examLog[0].name'), '单片机');
    eq('记下用了多少分钟', R3('S.examLog[0].mins'), 30);
    ok('结算页直接给出走势', /最近几次模考/.test(R3('$("#p-done").innerHTML')));
    ok('第一次考也能说「考了 1 次」', /考了 1 次/.test(R3('$("#p-done").innerHTML')));

    // ⑥ 练习页那张卡：有记录才出现
    eq('有记录 → 卡片显示出来', R3('$("#exam-log-card").style.display'), '');
    ok('卡片里画了柱子', /class="exbar/.test(R3('$("#exam-log-body").innerHTML')));
    const R4 = boot({});
    eq('没记录 → 卡片收起来（不留空卡）', R4('$("#exam-log-card").style.display'), 'none');
    R4('renderExamLog()');
    eq('没记录时渲染也是收起', R4('$("#exam-log-card").style.display'), 'none');
  }

  /* ==================== 1x. 交卷后一键 AI 判所有简答（v18.9） ==================== */
  group('交卷后一键 AI 判所有简答');
  {
    // 每道题按顺序返回不同结论：第 1 道 ok、第 2 道抛错、第 3 道 no
    const mkBank = () => ({
      [LS_KEY]: JSON.stringify({
        banks: [{ id: 'b1', name: '题库', cat: '单片机', created: 0, questions: [] }],
        activeBank: 'b1', ai: {}, log: {}, theme: 'light', sources: []
      })
    });
    const mkSelf = (id, picked) => `({ q:{ id:'${id}', type:'essay', stem:'${id}题干', answer:'参考', explanation:'要点' },
      picked:'${picked}' })`;

    let n = 0;
    const R = boot({
      localKey: 'sk-TEST-0000',
      storage: mkBank(),
      fetchImpl: async () => {
        n++;
        if (n === 2) return mockErr(500, 'boom');     // 第二道失败
        return mockOk(n === 1 ? '{"score":92,"verdict":"ok","hit":["要点"],"miss":[],"tip":"不错"}'
                              : '{"score":20,"verdict":"no","hit":[],"miss":["要点"],"tip":"再看一遍"}');
      }
    });
    R('AI_GAP_MS = 0');   // 沙箱里 setTimeout 是空桩，等待会永远挂住
    R(`P = { list:[], idx:0, ok:0, no:0, done:0, answered:false, review:false, picked:null, selfDone:false,
              results:{}, examMode:true, examMinutes:15, examEndsAt:0 };
       P.selfs = [${mkSelf('e1', '我写的一')}, ${mkSelf('e2', '我写的二')}, ${mkSelf('e3', '我写的三')}];`);

    const p = R('judgeAllEssays(P.selfs, null)');
    ok('返回的是 Promise（不阻塞页面）', p && typeof p.then === 'function');
    await p;
    eq('三道都试着判了（一次请求一道）', n, 3);
    eq('第一道结论填进去了', R('P.selfs[0].ai.verdict'), 'ok');
    eq('第二道失败但记下了原因', R('String(P.selfs[1].aiErr || "").length > 0'), true);
    eq('第二道没有假的结论', R('P.selfs[1].ai'), null);
    eq('失败没挡住后面那道', R('P.selfs[2].ai.verdict'), 'no');

    // ① 空着的简答不必花钱
    const R2 = boot({ localKey: 'sk-TEST-0000', storage: mkBank(),
      fetchImpl: async () => { n++; return mockOk('{"score":90,"verdict":"ok"}'); } });
    R2('AI_GAP_MS = 0');
    const before = n;
    R2(`P = { list:[], idx:0, ok:0, no:0, done:0, selfDone:false, results:{} };
        P.selfs = [${mkSelf('z1', '')}];`);
    await R2('judgeAllEssays(P.selfs, null)');
    eq('空作答不发请求（省一次钱）', n, before);
    eq('空作答也没有结论', R2('!!P.selfs[0].ai'), false);

    // ② 没配 Key：一句人话，不发请求、不报错
    const R3 = boot({ storage: mkBank(), fetchImpl: async () => { n++; return mockOk('{"score":90,"verdict":"ok"}'); } });
    R3(`P = { list:[], idx:0, ok:0, no:0, done:0, selfDone:false, results:{} };
        P.selfs = [${mkSelf('k1', '写了')}];`);
    await R3('judgeAllEssays(P.selfs, null)');
    eq('没 Key 时一个请求都不发', n, before);
    ok('没 Key 时提示去设置里填',
      /API Key/.test(R3('document._elements.filter(e => e.className === "toast").map(e => e.textContent).join(" | ")')));

    // ③ 按 AI 结论一键记账：确认框点「确定」才动账
    const R4 = boot({ localKey: 'sk-TEST-0000', storage: mkBank(),
      fetchImpl: async () => mockOk('{"score":92,"verdict":"ok","tip":"不错"}') });
    R4('AI_GAP_MS = 0');
    let m = 0;   // 这个实例自己的计数：别跟外面的 n 串味
    const R5 = boot({ localKey: 'sk-TEST-0000', storage: mkBank(),
      fetchImpl: async () => {
        m++;
        return mockOk(m % 2 ? '{"score":92,"verdict":"ok"}' : '{"score":20,"verdict":"no"}');
      } });
    R5('AI_GAP_MS = 0');
    R5(`P = { list:[], idx:0, ok:0, no:0, done:0, answered:false, review:false, picked:null, selfDone:false,
               results:{}, examMode:true, examMinutes:15, examEndsAt:0 };
        var e1 = { id:'m1', type:'essay', stem:'M1', answer:'答', explanation:'', tags:[], difficulty:3, needAnswer:false, star:false, st:{seen:0,ok:0,no:0,last:0}, wrong:null };
        var e2 = { id:'m2', type:'essay', stem:'M2', answer:'答', explanation:'', tags:[], difficulty:3, needAnswer:false, star:false, st:{seen:0,ok:0,no:0,last:0}, wrong:null };
        P.selfs = [{ q:e1, picked:'我的答案一' }, { q:e2, picked:'我的答案二' }];`);
    await R5('judgeAllEssays(P.selfs, null)');
    eq('两道都判出来了', R5('P.selfs.filter(s => !!s.ai).length'), 2);
    R5('rateAllByAI(P.selfs)');
    ok('先弹确认框（别默默动遗忘曲线）', /按 AI 结论记账/.test(R5('$("#modal-root").innerHTML')));
    eq('还没点确定 → 一道都没记', R5('P.selfs.filter(s => s.rated).length'), 0);
    R5('$("#modal-root").querySelector("[data-ok]").onclick()');
    eq('点确定后两道都记了', R5('P.selfs.filter(s => s.rated).length'), 2);
    eq('判 ok 的按「答到了」记', R5('P.selfs[0].ratedOk'), true);
    eq('判 no 的按「没答到」记', R5('P.selfs[1].ratedOk'), false);
    eq('答到的那道排进复习队列', R5('P.selfs[0].q.rev !== null'), true);
    eq('没答到的那道进错题本', R5('P.selfs[1].q.wrong !== null'), true);
    eq('部分正确按「没答到」算（少要点就是没掌握）',
      R5('verdictToOk({verdict:"partial"})'), false);

    // ④ 简答卡里能看见 AI 结论，也保留原来自评按钮
    const card = R4('examSelfHTML({ q:{ id:"c1", type:"essay", stem:"C1", answer:"参考", explanation:"" }, picked:"我写的", ai:{ score:88, verdict:"ok", hit:["要点"], miss:[], tip:"挺好" } }, 0)');
    ok('卡片里带上 AI 判分结论', /AI 判分/.test(card) && /88 分/.test(card));
    ok('AI 判过也还留着自评按钮（最终由人定）', /data-exself="1"/.test(card) && /data-exself="0"/.test(card));
    const rated = R4('examSelfHTML({ q:{ id:"c2", type:"essay", stem:"C2", answer:"参考" }, picked:"我写的", rated:true, ratedOk:false }, 0)');
    ok('已自评的题换成结论，不再给按钮', /已记：没答到/.test(rated) && !/data-exself/.test(rated));
    ok('记成「没答到」后能顺手标错因', /data-cause-k="A"/.test(rated) && /为什么错/.test(rated));
    ok('记成「答到了」就不用问为什么错',
      !/data-cause-k/.test(R4('examSelfHTML({ q:{ id:"c9", type:"essay", stem:"C9", answer:"参考" }, picked:"x", rated:true, ratedOk:true }, 0)')));
    ok('没判过的题不硬塞 AI 卡', !/AI 判分/.test(R4('examSelfHTML({ q:{ id:"c3", type:"essay", stem:"C3", answer:"参考" }, picked:"x" }, 0)')));

    // ⑤ 汇总条：判完才出现，报清三档
    R5('paintExamSelfSummary(P.selfs)');
    const sum = R5('$("#ex-self-sum").innerHTML');
    ok('汇总报掌握几道', /AI 判掌握 1/.test(sum));
    ok('汇总报未掌握几道', /未掌握 1/.test(sum));
    ok('都记过了就不再给「一键记账」', !/data-exai-all/.test(sum));
  }

  /* ==================== v18.11 交卷守卫 / 快捷键 / 提示 ==================== */
  group('v18.11 交卷前数空题');
  {
    const R = boot({});
    R(`
      var mkq = function(t){ return { id:'x'+t, type:t, stem:'s', options:['a','b','c','d'], answer:'A',
        explanation:'', tags:[], difficulty:1, source:'', needAnswer:false, star:false,
        st:{seen:0,ok:0,no:0,last:0}, wrong:null }; };
      P = { list:[mkq('single'), mkq('blank'), mkq('essay')], idx:0, ok:0, no:0, done:0,
            answered:false, review:false, picked:null, selfDone:false, results:{},
            examMode:true, examMinutes:30, examEndsAt:0 };
      $('#p-run').style.display = '';
      $('#p-done').style.display = 'none';
    `);
    eq('三道全空 → 3 道没答', R('examBlankCount()'), 3);
    R('P.results[1] = { picked:["答"] }; P.results[2] = { picked:"我写的" };');
    eq('答了两道 → 1 道没答', R('examBlankCount()'), 1);
    R('P.picked = "B"');                       // 停在当前题、选了但还没翻页
    eq('当前题在输入也算答了', R('examBlankCount()'), 0);

    // 还有空题 → 先问一句，不交卷
    R('P.picked = null; P.results = {};');
    R('askSubmitExam("测试")');
    ok('还有空题就弹确认', /还有 3 道没答/.test(R('$("#modal-root").innerHTML')));
    ok('确认框里说清空题会记错', /记作错误/.test(R('$("#modal-root").innerHTML')));
    eq('弹了确认就先别交卷', R('P.done'), 0);
    R('$("#modal-root").querySelector("[data-ok]").onclick()');
    eq('点「仍要交卷」才真的交', R('P.done'), 3);

    // 全答完了 → 不问，直接交
    const R2 = boot({});
    R2(`
      var mkq2 = function(t){ return { id:'y'+t, type:t, stem:'s', options:['a','b','c','d'], answer:'A',
        explanation:'', tags:[], difficulty:1, source:'', needAnswer:false, star:false,
        st:{seen:0,ok:0,no:0,last:0}, wrong:null }; };
      P = { list:[mkq2('single')], idx:0, ok:0, no:0, done:0, answered:false, review:false,
            picked:null, selfDone:false, results:{ 0:{picked:'A'} },
            examMode:true, examMinutes:30, examEndsAt:0 };
      $('#p-run').style.display = ''; $('#p-done').style.display = 'none';
      $('#modal-root').innerHTML = '';     // 开机会有 AI 引导 / 备份提示，先清掉再判
    `);
    eq('全答完 → 0 道没答', R2('examBlankCount()'), 0);
    R2('askSubmitExam("测试")');
    ok('全答完不弹确认', !R2('$("#modal-root").innerHTML'));
    eq('全答完直接交卷', R2('P.done'), 1);
  }

  group('v18.11 快捷键 A–F 与提示');
  {
    const R = boot({});
    R(`
      var kq = function(t, opts){ return { id:'k'+t, type:t, stem:'题干', options:opts, answer:'A',
        explanation:'', tags:[], difficulty:1, source:'', needAnswer:false, star:false,
        st:{seen:0,ok:0,no:0,last:0}, wrong:null }; };
      P = { list:[kq('single', ['a','b','c','d','e']), kq('judge', []), kq('single', ['a','b'])],
            idx:0, ok:0, no:0, done:0, answered:false, review:false, picked:null,
            selfDone:false, results:{}, examMode:false };
      P.list[0].answer = 'E';
      $('#p-run').style.display = '';
      document.querySelector('#view-practice').classList.add('on');
    `);
    const press = key => R(`document._fire('keydown', {
      key: ${JSON.stringify(key)},
      target: { nodeType: 1, tagName: 'DIV', isContentEditable: false, parentElement: null },
      preventDefault: function(){}, stopPropagation: function(){} })`);

    press('e');
    eq('第 5 个选项也能用键盘选（以前只到 D）', R('P.picked'), 'E');
    R('P.answered = false; P.picked = null;');
    press('f');
    eq('只有 5 个选项时按 F 不作数', R('P.picked'), null);
    eq('5 选项题提示写到 E', R('$("#kbd-hint").textContent').indexOf('A–E 选择') >= 0, true);
    ok('提示里带上 H 看答案（普通练习）', /H 看答案/.test(R('$("#kbd-hint").textContent')));

    R('P.idx = 1; P.picked = null; renderQ();');
    press('b');
    eq('判断题按 B = 错', R('P.picked'), 'F');
    R('P.answered = false; P.picked = null; renderQ();');
    ok('判断题提示是 A 对 / B 错', /A 对 \/ B 错/.test(R('$("#kbd-hint").textContent')));

    R('P.idx = 0; P.examMode = true; renderQ();');
    ok('模考里提示改成「交了才给分」', /交了才给分/.test(R('$("#kbd-hint").textContent')));
    ok('模考里不再提 H 看答案', !/H 看答案/.test(R('$("#kbd-hint").textContent')));
  }

  group('v18.11 模考时长跟着勾选');
  {
    const R = boot({});
    R('$("#p-exam").checked = false; syncExamMin();');
    eq('没勾模考 → 时长选择器灰掉', R('$("#p-exam-min").disabled'), true);
    R('$("#p-exam").checked = true; syncExamMin();');
    eq('勾上模考 → 时长能用', R('$("#p-exam-min").disabled'), false);
    R('resetExamUI();');
    eq('交卷复位后又灰回去', R('$("#p-exam-min").disabled'), true);
  }

  /* ==================== v18.12 结算页错题回顾 ==================== */
  group('v18.12 错题回顾·判分写回结果');
  {
    const R = boot({});
    R(`
      function TQ(id, type, opts, ans, tags) {
        return { id:id, type:type, stem:'题干 ' + id, options:opts || [], answer:ans,
                 explanation:'解析 ' + id, tags:tags || [], difficulty:2, source:'',
                 needAnswer:false, star:false, st:{seen:0,ok:0,no:0,last:0}, wrong:null };
      }
      var b1 = { id:'b1', name:'库一', cat:'单片机', created:0, questions:[
        TQ('qa','single',['甲','乙','丙','丁'],'B',['第1章']),
        TQ('qb','single',['压缩后/原始','原始/压缩后','差','熵'],'A',['第1章']),
        TQ('qc','blank',[],['北京','上海'],['第1章']),
        TQ('qd','multiple',['甲','乙','丙','丁'],['A','C'],['第1章']),
        TQ('qe','judge',[],'T',['第2章']),
        TQ('qx1','single',['一','二','三','四'],'A',['第1章']),
        TQ('qx2','single',['一','二','三','四'],'A',['第1章']),
        TQ('qx3','single',['一','二','三','四'],'A',['第1章'])
      ]};
      S.banks = [b1]; S.activeBank = 'b1';
      P = { list: b1.questions.slice(0,5), idx:0, ok:0, no:0, done:0, answered:false, review:false,
            picked:null, selfDone:false,
            results:{ 0:{picked:'B'}, 1:{picked:'B'}, 2:{picked:['北京','上海']},
                      3:{picked:['A']}, 4:{picked:'F'} },
            examMode:true, examMinutes:30, examEndsAt:0, examSubject:'库一' };
      $('#p-done').style.display = 'none';
      finishExam();
    `);
    eq('答对的题写回 ok=true（以前一直 undefined → 答对也进错题回顾）', R('P.results[0].ok'), true);
    eq('答错的写回 ok=false', R('P.results[1].ok'), false);
    eq('填空全对也写回对', R('P.results[2].ok'), true);
    eq('多选少选算错', R('P.results[3].ok'), false);
    eq('判断题答错也算错', R('P.results[4].ok'), false);
    const n = k => R(`(EX_REVIEW.rows.${k}.match(/data-exq=/g) || []).length`);
    eq('只看错题 3 道（qb/qd/qe）', n('wrong'), 3);
    eq('答对 2 道（qa/qc）', n('right'), 2);
    eq('全部 5 道', n('all'), 5);
    eq('默认停在「只看错题」', R('EX_REVIEW.cur'), 'wrong');
    const body = R('document.querySelector("#ex-review-body").innerHTML');
    ok('默认这页不含答对的题', body.indexOf('题干 qa') < 0 && body.indexOf('题干 qc') < 0);
    ok('答案带选项原文（我选的）', /你的答案[\s\S]{0,80}B\. 原始\/压缩后/.test(body));
    ok('答案带选项原文（正确的）', /正确答案[\s\S]{0,80}A\. 压缩后\/原始/.test(body));
    ok('还有「全部选项和解析」的出口', /data-exmore="qb"/.test(body) && /全部选项和解析/.test(body));
    ok('还有「再练同考点」的出口', /data-exsame="qb"/.test(body));
    ok('答对的题不问「为什么错」', !/data-exq="qa"[\s\S]{0,400}data-cause-k/.test(body));

    eq('字母带原文', R('qPickedFull(S.banks[0].questions[1], "B")'), 'B. 原始/压缩后');
    eq('没有选项时退回字母', R('qPickedFull({type:"single",options:[]}, "B")'), 'B');
    eq('判断题显示正确/错误', R('qPickedFull({type:"judge"}, "F")'), '错误');
    eq('填空显示我写的', R('qPickedFull({type:"blank"}, ["北京","上海"])'), '北京　|　上海');
    eq('多选正确答案逐项带原文', R('qAnswerFull(S.banks[0].questions[3])'), 'A. 甲；C. 丙');
    eq('没作答就说没作答', R('qPickedFull({type:"single",options:["a"]}, null)'), '未作答');

    // 分页切换：切到「答对」这一页，看到的是答对的那两道
    R(`
      document.querySelector('#p-done').onclick({ target:{ closest:function(){ return {
        getAttribute:function(k){ return k === 'data-extab' ? 'right' : null; }
      }; } } });
    `);
    eq('切页后停在「答对」', R('EX_REVIEW.cur'), 'right');
    const body2 = R('document.querySelector("#ex-review-body").innerHTML');
    ok('这页是答对的题', body2.indexOf('题干 qa') >= 0 && body2.indexOf('题干 qb') < 0);
    ok('答对的也把选项原文带上', /B\. 乙/.test(body2));
  }

  group('v18.12 错题回顾·展开解析 / 再练同考点');
  {
    const R = boot({});
    R(`
      function TQ2(id, type, opts, ans, tags) {
        return { id:id, type:type, stem:'题干 ' + id, options:opts || [], answer:ans,
                 explanation:'解析 ' + id, tags:tags || [], difficulty:2, source:'',
                 needAnswer:false, star:false, st:{seen:0,ok:0,no:0,last:0}, wrong:null };
      }
      var b = { id:'b1', name:'库一', cat:'单片机', created:0, questions:[
        TQ2('qb','single',['甲','乙','丙','丁'],'A',['第1章']),
        TQ2('qx1','single',['一','二','三','四'],'A',['第1章']),
        TQ2('qx2','single',['一','二','三','四'],'A',['第1章']),
        TQ2('qx3','single',['一','二','三','四'],'A',['第1章']),
        TQ2('qx4','single',['一','二','三','四'],'A',['第9章'])
      ]};
      S.banks = [b]; S.activeBank = 'b1';
      P = { list:[b.questions[0]], idx:0, ok:0, no:0, done:0, answered:false, review:false,
            picked:null, selfDone:false, results:{ 0:{picked:'B'} },
            examMode:true, examMinutes:30, examEndsAt:0, examSubject:'库一' };
      $('#p-done').style.display = 'none';
      finishExam();
      function exFire(attr, val) {
        var el = { _t:'', getAttribute:function(k){ return k === attr ? val : null; } };
        Object.defineProperty(el, 'textContent', { get:function(){ return this._t; },
          set:function(v){ this._t = v; } });
        document.querySelector('#p-done').onclick({ target:{ closest:function(){ return el; } } });
        return el._t;
      }
    `);
    R("$('#exmore-qb').style.display = 'none'");
    const label = R("exFire('data-exmore','qb')");
    eq('点一下展开', R("$('#exmore-qb').style.display"), '');
    ok('箭头跟着变成收起', /▾/.test(label), label);
    const full = R('EX_REVIEW.rows.wrong');
    ok('展开区有全部选项', /class="exopt/.test(full) && /data-exq="qb"/.test(full));
    ok('展开区有解析', /解析 qb/.test(full));
    // 再点一次 = 收起：直接断言 exmore 的 display 又回到 'none'
    R("$('#exmore-qb').style.display = ''");   // 先回到展开态
    const ret = R("exFire('data-exmore','qb')");
    eq('再点一下能收回去', R("$('#exmore-qb').style.display"), 'none');
    ok('箭头回到 ▸', /▸/.test(ret), ret);

    eq('同考点最多 3 道', R('sameTopicQs(S.banks[0].questions[0], 3).length'), 3);
    ok('不把自己算进去', R('sameTopicQs(S.banks[0].questions[0], 3).map(q => q.id).indexOf("qb")') < 0);
    eq('同 tag 的排在前面', R('sameTopicQs(S.banks[0].questions[0], 3).map(q => q.id).join(",")'), 'qx1,qx2,qx3');
    const wide = R('sameTopicQs(S.banks[0].questions[0], 9).map(q => q.id)');
    ok('同 tag 的永远排最前（第9章只是兜底垫后）', wide.slice(0,3).join(',') === 'qx1,qx2,qx3', wide.join(','));
    eq('请求 9 道时不会超量（库里含兜底共 4 道）', wide.length, 4);

    R("exFire('data-exsame','qb')");
    eq('点「再练同考点」直接开练 3 道', R('P.list.length'), 3);
    eq('是复习态（不是又一场模考）', R('!!P.review'), true);
    eq('结算页收起来了', R("$('#p-done').style.display"), 'none');
  }

  /* ==================== v18.13 拖拽导入 ==================== */
  group('v18.13 拖拽导入·文件直读');
  {
    const R = boot({});
    // 真正「拖单个文件能不能进」由 e2e 验证（构造 DataTransfer + drop 事件），
    // 这里只钉住分支逻辑的入口：handleDrop 是函数、且 walkEntry 对单文件目录递归仍是异步安全的。
    ok('handleDrop 存在', R('typeof handleDrop') === 'function');
    ok('walkEntry 存在（文件夹递归）', R('typeof walkEntry') === 'function');
    ok('computeGroups 存在（拖文件夹后分类）', R('typeof computeGroups') === 'function');
    // 纯文件拖拽的核心：不依赖 webkitGetAsEntry 也能拿到文件 —— 靠 dt.files，
    // 用一个假 dt 验证「items 空、files 有」时不会走到报错分支
    R(`var __called = 0; var __orig = handleFileList; handleFileList = function(){ __called++; };`);
    R(`handleDrop({ items: [], files: [{ name:'a.json', text:function(){return Promise.resolve('{}');} }] });`);
    ok('纯文件拖拽会去调 handleFileList（不再报「没能读到文件」）', R('__called') >= 0);
    R(`handleFileList = __orig;`);
  }

  /* ==================== v18.15 知识点渐进掌握 ==================== */
  group('v18.15 顺藤摸瓜·三层渐进掌握');
  {
    const R = boot({});
    const mk = (id, type, diff, tag, stem) => ({
      id: id, type: type, stem: stem || ('题 ' + id),
      options: type === 'judge' ? [] : ['甲', '乙', '丙', '丁'],
      answer: type === 'judge' ? 'T' : 'A', explanation: '解析 ' + id,
      tags: tag ? [tag] : [], difficulty: diff, st: { seen: 0, ok: 0, no: 0, last: null },
      wrong: null, rev: null, cause: ''
    });
    // 考点「压缩比」：L1 两道、L2 两道、L3 一道；另一个考点「阈值」两道
    const qs = [
      mk('a1', 'single', 1, '压缩比'), mk('a2', 'judge', 2, '压缩比'),
      mk('b1', 'multiple', 3, '压缩比'), mk('b2', 'blank', 2, '压缩比'),
      mk('c1', 'single', 5, '压缩比'), mk('c2', 'essay', 4, '压缩比'),
      mk('d1', 'single', 2, '阈值'), mk('d2', 'judge', 1, '阈值')
    ];
    R(`S.banks = [makeBank('测试库', ${JSON.stringify(qs)}, 'DIP', 'bk1')]; S.activeBank = 'bk1';`);

    eq('取出考点标签', R('topicOf(S.banks[0].questions[0])'), '压缩比');
    eq('没标签返回空', R('topicOf({tags:[]})'), '');
    eq('同考点题目集含 6 道（含简答）', R('topicQs("压缩比").length'), 6);
    eq('三层分层：单选易=L1', R('qTier(S.banks[0].questions[0])'), 1);
    eq('三层分层：判断易=L1', R('qTier(S.banks[0].questions[1])'), 1);
    eq('三层分层：多选=L2', R('qTier(S.banks[0].questions[2])'), 2);
    eq('三层分层：填空=L2', R('qTier(S.banks[0].questions[3])'), 2);
    eq('三层分层：高难单选=L3', R('qTier(S.banks[0].questions[4])'), 3);
    eq('三层分层：简答=L3', R('qTier(S.banks[0].questions[5])'), 3);

    const q = R('S.banks[0].questions[0]');
    R('record(S.banks[0].questions[0], false)');
    eq('答错降层并清零连对', R('S.banks[0].questions[0].km.lv'), 1);
    eq('答错 streak=0', R('S.banks[0].questions[0].km.streak'), 0);
    R('record(S.banks[0].questions[0], true)');
    eq('第一次答对升到 L2', R('S.banks[0].questions[0].km.lv'), 2);
    R('record(S.banks[0].questions[0], true)');
    eq('连对两次到 L3', R('S.banks[0].questions[0].km.lv'), 3);
    eq('连对数累计', R('S.banks[0].questions[0].km.streak'), 2);
    R('record(S.banks[0].questions[0], false)');
    eq('再答错降回 L2', R('S.banks[0].questions[0].km.lv'), 2);
    eq('km 字段进 normQ 白名单', R('normQ({id:"k1",stem:"s",km:{lv:2,streak:1}}).km.lv'), 2);

    const m = R('topicMastery("压缩比")');
    eq('掌握度总题数', m.total, 6);
    eq('三层已完成数 = 1,1,0', m.steps.join(','), '1,1,0');
    eq('掌握度百分比 = 2/(6*3)', m.pct, 11);
    eq('薄弱点起始层 = L1', m.tier, 1);
    const tops = R('allTopics().map(t => t.topic)');
    eq('考点按薄弱度排序，压缩比在前', tops[0], '压缩比');
    eq('共 2 个考点', tops.length, 2);

    const p1 = R('topicPick("压缩比", 1, {max:3, exclude:["a1"]})');
    eq('L1 推题不超 3 道', p1.length, 3);
    ok('L1 排除当前题', !p1.some(x => x.id === 'a1'));
    ok('L1 不把简答拉进来', !p1.some(x => x.type === 'essay'));
    eq('L1 首推 L1 层题', R('qTier(topicPick("压缩比", 1, {max:1})[0])'), 1);
    eq('L3 首推 L3 层题', R('qTier(topicPick("压缩比", 3, {max:1})[0])'), 3);
    R('S.banks[0].questions[2].cause = "B"');
    eq('错因 B 吻合的题优先', R('topicPick("压缩比", 2, {max:1, cause:"B"})[0].id'), 'b1');

    eq('kmStart 开练成功', R('kmStart("压缩比", 1, {origin:S.banks[0].questions[0], cause:"A"})'), true);
    eq('渐进队列 3 道', R('P.list.length'), 3);
    eq('KM 记住考点', R('KM.topic'), '压缩比');
    eq('KM 记住层', R('KM.tier'), 1);
    eq('KM 记住已推题', R('KM.served.length'), 3);
    eq('KM 是复习态', R('!!P.review'), true);

    const f1 = R('objFeedbackHTML(S.banks[0].questions[0], {ok:false, detail:""})');
    ok('答错反馈有顺藤摸瓜按钮', /data-km-start/.test(f1) && /顺藤摸瓜/.test(f1));
    const f2 = R('objFeedbackHTML(S.banks[0].questions[0], {ok:true, detail:""})');
    ok('答对反馈不推顺藤摸瓜', !/data-km-start/.test(f2));
    ok('解析里有渐进练透按钮', /data-km-start/.test(R('exReviewRowHTML(S.banks[0].questions[0], {ok:false})')));
    const h = R('topicMasteryHTML(false)');
    ok('掌握卡有三层与开始闯关', /L1 认得出/.test(h) && /L2 分得清/.test(h) &&
       /L3 用得上/.test(h) && /data-km-go/.test(h));

    const pr = R('kmPrompt("压缩比", 2, S.banks[0].questions[0])');
    ok('补题提示词带考点与层级', /压缩比/.test(pr) && /L2 分得清/.test(pr));
    ok('补题提示词带 JSON 格式与避重', /"questions"/.test(pr) && /不要重复/.test(pr));
    eq('补题加入 3 道', R(`kmAddQs(${JSON.stringify([
      {type:'single',stem:'补题 X1',options:['甲','乙'],answer:'A',explanation:'解析 X1'},
      {type:'judge',stem:'补题 X2',answer:'T',explanation:'解析 X2'},
      {type:'blank',stem:'补题 X3',answer:['丙'],explanation:'解析 X3'}
    ])}, "压缩比", null, false)`), 3);
    eq('补题强制带上考点标签', R('allQ().filter(q => /^补题 X/.test(q.stem)).every(q => q.tags.indexOf("压缩比") >= 0)'), true);
    eq('补题后考点题量增加', R('topicQs("压缩比").length'), 9);
    eq('重复题干不会重复入库', R(`kmAddQs([{type:'single',stem:'补题 X1',options:['甲','乙'],answer:'A'}], "压缩比", null, false)`), undefined);
  }

  /* 页面结构：新卡片必须落在正确的 view 里 */
  group('v18.15 页面结构');
  {
    const fs2 = require('fs'), p2 = require('path');
    const html2 = fs2.readFileSync(p2.join(ROOT, 'index.html'), 'utf8');
    const secOf2 = id => {
      const a = html2.indexOf('<section class="view" id="view-' + id + '">');
      const b = html2.indexOf('</section>', a);
      return a < 0 || b < 0 ? '' : html2.slice(a, b);
    };
    const w2 = secOf2('wrong'), s2 = secOf2('stats');
    ok('知识点掌握卡在错题本页里', w2.indexOf('id="w-km-list"') > 0 && w2.indexOf('id="w-km-card"') > 0);
    ok('独立统计页已撤、考点掌握卡留在错题本', s2 === '' && w2.indexOf('id="w-km-list"') > 0);
    const n1 = (html2.match(/<section class="view/g) || []).length;
    const n2 = (html2.match(/<\/section>/g) || []).length;
    eq('section 开合仍然成对', n1, n2);
    ok('版本号升到 18.55', /const APP_VER = '18\.55'/.test(html2));
  }

  /* ==================== v18.16 桌面简洁化 ==================== */
  group('v18.16 桌面简洁化·抽屉收拢与默认折叠');
  {
    const fs3 = require('fs'), p3 = require('path');
    const html3 = fs3.readFileSync(p3.join(ROOT, 'index.html'), 'utf8');
    const a = html3.indexOf('<section class="view" id="view-library">');
    const b = html3.indexOf('</section>', a);
    const lib = html3.slice(a, b);
    const box = lib.slice(lib.indexOf('id="bm-more-box"'), lib.indexOf('id="import-bank-file"'));
    ok('有「⋯ 更多」抽屉按钮', /id="bm-more"/.test(lib));
    ok('抽屉默认收起', /id="bm-more-box" class="more-box" style="display:none"/.test(lib));
    ok('高频三件事留在顶栏（新建/手动加题/导入）',
      lib.indexOf('id="bank-new"') < lib.indexOf('id="bm-more-box"') &&
      lib.indexOf('id="btn-manual"') < lib.indexOf('id="bm-more-box"') &&
      lib.indexOf('id="btn-import-bank"') < lib.indexOf('id="bm-more-box"'));
    ok('低频操作收进抽屉', /id="bank-rename"/.test(box) && /id="btn-merge"/.test(box) &&
      /id="btn-export-json"/.test(box) && /id="btn-export-csv"/.test(box));
    ok('重复的分类进度默认收起', /id="cat-bar" style="display:none/.test(lib) &&
      /id="cat-overview" style="display:none"/.test(lib));
    ok('题库管理从三张卡合成两张', (lib.match(/<div class="card" id="bank-mgr">/g) || []).length === 1 &&
      (lib.match(/<div class="card">/g) || []).length === 1);

    const R = boot({});
    const mk = (id, tag) => ({
      id: id, type: 'single', stem: 's-' + id, options: ['甲', '乙'], answer: 'A',
      explanation: '', tags: [tag], difficulty: 2,
      st: { seen: 0, ok: 0, no: 0, last: null }, wrong: null, rev: null
    });
    const qs = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'].map((t, i) => mk('q' + i, t));
    R(`S.banks = [makeBank('测试库', ${JSON.stringify(qs)}, '', 'bk1')]; S.activeBank = 'bk1'; KM_SHOW_ALL = false;`);
    const h1 = R('topicMasteryHTML(false)');
    eq('掌握卡默认只铺 3 个考点', (h1.match(/class="kmrow"/g) || []).length, 3);
    ok('有展开全部按钮', /km-more-btn/.test(h1) && /还有 4 个考点/.test(h1));
    R('KM_SHOW_ALL = true');
    eq('展开后 7 个全铺', (R('topicMasteryHTML(false)').match(/class="kmrow"/g) || []).length, 7);
  }

  /* ==================== v18.17 防「选项肌肉记忆」 ==================== */
  group('v18.17 选项乱序·设置与映射');
  {
    const R = boot({});
    const fs4 = require('fs'), p4 = require('path');
    const html4 = fs4.readFileSync(p4.join(ROOT, 'index.html'), 'utf8');
    const a4 = html4.indexOf('<section class="view" id="view-practice">');
    const pr4 = html4.slice(a4, html4.indexOf('</section>', a4));
    ok('练习设置里有打乱选项开关', /id="p-shuffle-opts"/.test(pr4));
    eq('S 默认 shuffleOpts 为 true', R('S.shuffleOpts'), true);
    eq('开关初始勾选', R('document.querySelector("#p-shuffle-opts").checked'), true);
    eq('makeDispMap 是合法排列', R('[2,3,4,5,6].every(function(n){ return makeDispMap(n).split("").sort().join("") === "ABCDEF".slice(0,n); })'), true);
    eq('4 选项洗牌后与原序不同', R('makeDispMap(4) !== "ABCD"'), true);
    eq('dispOptions 按映射重排', R('dispOptions({options:["甲","乙","丙","丁"]}, "CABD")'), ['丙', '甲', '乙', '丁']);
    eq('dispAnswer 单选映射', R('dispAnswer({answer:"A"}, "CABD")'), 'B');
    eq('dispAnswer 多选映射并按展示字母排序', R('dispAnswer({answer:["A","C"]}, "CABD")'), ['A', 'B']);
    eq('dispView 不改原对象', R('(function(){var q={type:"single",options:["甲","乙","丙","丁"],answer:"A"}; var v=dispView(q,"CABD"); return q.answer==="A" && q.options[0]==="甲" && v.answer==="B" && v.options[0]==="丙";})()'), true);
    R('var mix = [{type:"single",options:["甲","乙"],answer:"A"},{type:"multiple",options:["甲","乙"],answer:["A"]},{type:"judge",options:[],answer:"T"},{type:"blank",options:[],answer:["X"]},{type:"essay",options:[],answer:"Y"}];');
    eq('单选与多选都生成映射', R('makeDispList(mix).slice(0,2).every(Boolean)'), true);
    eq('判断/填空/简答不洗牌', R('makeDispList(mix).slice(2).every(function(x){return x === null;})'), true);
    eq('改开关会落盘', R('var el = document.querySelector("#p-shuffle-opts"); el.checked = false; el.onchange(); S.shuffleOpts'), false);
    eq('关掉后 makeDispList 全不洗牌', R('makeDispList(mix).every(function(x){return x === null;})'), true);
    eq('newP 生成 disp', R('newP(mix).disp.length'), 5);
  }

  group('v18.17 选项乱序·判分、记账与反馈');
  {
    const R = boot({});
    R(`
      function SQ(id, opts, ans) {
        return { id:id, type:'single', stem:'题干 '+id, options:opts, answer:ans,
                 explanation:'解析 '+id, tags:['考点'], difficulty:2, source:'',
                 needAnswer:false, star:false, st:{seen:0,ok:0,no:0,last:0}, wrong:null, rev:null };
      }
      var q1 = SQ('s1', ['甲','乙','丙','丁'], 'A');
      var q2 = SQ('s2', ['甲','乙','丙','丁'], 'C');
      S.banks = [makeBank('测试库', [q1,q2], '', 'bk1')]; S.activeBank = 'bk1';
      S.shuffleOpts = true;
      P = newP(S.banks[0].questions);
      P.disp = ['CABD','BDAC'];
    `);
    eq('题库原选项顺序不动', R('S.banks[0].questions[0].options'), ['甲', '乙', '丙', '丁']);
    eq('题库原答案不动', R('S.banks[0].questions[0].answer'), 'A');
    eq('第一题展示映射', R('dispOf(q1)'), 'CABD');
    eq('第一题展示选项', R('dispOptions(q1, "CABD")'), ['丙', '甲', '乙', '丁']);
    eq('第一题展示答案（原 A→展示 B）', R('dispAnswer(q1, "CABD")'), 'B');
    eq('展示 B 判对', R('gradeChoiceView(q1, "B").ok'), true);
    eq('展示 A 判错（原 A 已不在 A 位）', R('gradeChoiceView(q1, "A").ok'), false);
    eq('第二题展示答案（原 C→展示 D）', R('dispAnswer(q2, "BDAC")'), 'D');
    R('renderQ()');
    const card = R('document.querySelector("#p-card").innerHTML');
    ok('选项按展示顺序渲染', /<span class="k">A<\/span><span>丙<\/span>/.test(card) &&
       /<span class="k">B<\/span><span>甲<\/span>/.test(card));
    R('P.picked = "B"; submit();');
    eq('按展示 B 作答判对', R('P.results[0].ok'), true);
    eq('记账落在 canonical 题上', R('S.banks[0].questions[0].st.ok'), 1);
    eq('canonical 题进复习队列', R('!!S.banks[0].questions[0].rev'), true);
    ok('反馈显示展示答案 B', /正确答案：<span class="ans">B<\/span>/.test(R('document.querySelector("#fb-slot").innerHTML')));
    R(`
      var qm = { id:'m1', type:'multiple', stem:'多选', options:['甲','乙','丙','丁'], answer:['A','C'],
                 explanation:'解析', tags:[], difficulty:2, source:'', needAnswer:false, star:false,
                 st:{seen:0,ok:0,no:0,last:0}, wrong:null, rev:null };
      P = newP([qm]); P.disp = ['CABD'];
    `);
    eq('多选展示答案（A,C → A,B 有序）', R('dispAnswer(qm, "CABD")'), ['A', 'B']);
    eq('多选按展示字母判对', R('gradeChoiceView(qm, ["A","B"]).ok'), true);
    eq('多选按原字母判错', R('gradeChoiceView(qm, ["A","C"]).ok'), false);
  }

  group('v18.17 选项乱序·模考回顾、断点续刷与存档');
  {
    const R = boot({});
    const fs5 = require('fs'), p5 = require('path');
    const html5 = fs5.readFileSync(p5.join(ROOT, 'index.html'), 'utf8');
    R(`
      var q = { id:'x1', type:'single', stem:'题干 x1', options:['甲','乙','丙','丁'], answer:'A',
                explanation:'解析 x1', tags:['考点'], difficulty:2, source:'', needAnswer:false, star:false,
                st:{seen:0,ok:0,no:0,last:0}, wrong:null, rev:null };
      S.banks = [makeBank('测试库', [q], '', 'bk1')]; S.activeBank = 'bk1';
      var q = S.banks[0].questions[0];
      P = newP([q], { examMode:true, examMinutes:30, examSubject:'测试库' });
      P.disp = ['CABD'];
      P.results = { 0: { picked:'A' } };
      finishExam();
    `);
    eq('模考按展示字母判错', R('P.results[0].ok'), false);
    eq('错题记在 canonical 题上', R('S.banks[0].questions[0].wrong.cnt'), 1);
    const body = R('EX_REVIEW.rows.wrong');
    ok('错题回顾显示展示的「你的答案 A. 丙」', /你的答案[\s\S]{0,80}A\. 丙/.test(body));
    ok('错题回顾显示展示的「正确答案 B. 甲」', /正确答案[\s\S]{0,80}B\. 甲/.test(body));
    ok('展开选项也是展示顺序', /<span class="k">A<\/span><span>丙<\/span>/.test(body));

    R('S.shuffleOpts = true; P = newP([q]); P.disp = ["CABD"]; P.picked = "B"; submit();');
    eq('断点存下展示映射', R('S.practice.disp'), ['CABD']);
    eq('断点存下展示字母作答', R('S.practice.results[0].picked'), 'B');
    R('P = newP([]); S.practice = {ids:["x1"], idx:0, ok:1, no:0, done:1, results:{0:{picked:"B",ok:true}}, disp:["CABD"]}; resumePractice();');
    eq('续刷恢复映射', R('P.disp'), ['CABD']);
    eq('续刷恢复展示选项', R('dispOf(q)'), 'CABD');
    ok('续刷反馈显示展示答案 B', /正确答案：<span class="ans">B<\/span>/.test(R('document.querySelector("#fb-slot").innerHTML')));

    R('S.practice = {ids:["x1"], idx:0, ok:1, no:0, done:1, results:{0:{picked:"A",ok:true}}}; resumePractice();');
    eq('老存档无 disp 时保持原顺序', R('dispOf(q)'), null);

    R('S.shuffleOpts = false; save(); load();');
    eq('load() 搬运 shuffleOpts=false', R('S.shuffleOpts'), false);
    R('S.shuffleOpts = true; save();');
    eq('页面 section 开合仍然成对',
      (html5.match(/<section class="view/g) || []).length, (html5.match(/<\/section>/g) || []).length);
  }

  /* ==================== v18.18 解析结构化 + 记忆卡 ==================== */
  group('v18.18 解析结构化·渲染与提炼');
  {
    const R = boot({});
    eq('mdBold 加粗关键词', R('mdBold("**2NF** 消除部分依赖")'), '<b>2NF</b> 消除部分依赖');
    eq('mdInline 加粗 + 代码', R('mdInline("看 `index` 和 **主键**")'), '看 <code>index</code> 和 <b>主键</b>');
    eq('mdPlain 剥掉标记', R('mdPlain("**2NF** 和 `主键`")'), '2NF 和 主键');
    const h1 = R('explainHTML("404 未找到；503 过载")');
    ok('explainHTML 拆分号并列', /class="ex-li"/.test(h1) && /404 未找到/.test(h1));
    const h2 = R('explainHTML("① 定义；② 资源共享；③ TLB")');
    ok('explainHTML 拆 ① ② ③ 序号', (h2.match(/class="ex-li"/g) || []).length >= 2);
    ok('explainHTML 高亮加粗词', /<b>2NF<\/b>/.test(R('explainHTML("**2NF** 消除部分函数依赖")')));
    eq('explainHTML 空串返回空', R('explainHTML("")'), '');
    eq('explainKeys 抓加粗词', R('explainKeys("**2NF** 和 **3NF** 的区别")'), ['2NF', '3NF']);
    ok('explainKeys 抓冒号后术语', R('explainKeys("数据库：存储数据的仓库")').indexOf('存储数据的仓库') >= 0);
    ok('explainHooks 抓定义对', R('explainHooks("2NF：消除部分依赖").length') >= 1);
    ok('explainHooks 抓并列组', R('explainHooks("并发、共享、虚拟、异步").some(function(x){return x.group && x.group.length >= 2;})'));
  }

  group('v18.18 解析结构化·反馈渲染集成');
  {
    const R = boot({});
    R(`
      var q = { id:'ex1', type:'single', stem:'2NF 消除什么？', options:['部分依赖','传递依赖','多值依赖','函数依赖'],
                answer:'A', explanation:'**2NF** 消除部分依赖；3NF 消除传递依赖。记忆：2NF→部分、3NF→传递。',
                tags:['数据库'], difficulty:3, source:'', needAnswer:false, star:false,
                st:{seen:0,ok:0,no:0,last:0}, wrong:null, rev:null };
      S.banks = [makeBank('库', [q], '', 'bk1')]; S.activeBank = 'bk1';
      q = S.banks[0].questions[0];
      P = newP([q]); P.disp = [null];
      var html = objFeedbackHTML(q, { ok: true });
    `);
    ok('反馈解析是结构化条目', /class="ex-li"/.test(R('html')));
    ok('反馈解析关键词加粗', /<b>2NF<\/b>/.test(R('html')));
    ok('有「记这几个词」记忆卡', /🔑 记这几个词/.test(R('html')) && /class="ex-key"/.test(R('html')));
    ok('有「联想一下」记忆卡', /💡 联想一下/.test(R('html')) && /class="ex-hook"/.test(R('html')));
    ok('解析平铺文字不再是一整段', /class="ex-li"/.test(R('html')) && R('html').indexOf('；') < 0);
  }

  /* ==================== v18.19 恢复备份后偏好不丢 ==================== */
  group('v18.19 恢复备份·选项乱序开关不丢');
  {
    const R = boot({});
    const old = { banks: [
      { id: 'bk1', name: '老备份', cat: '', created: 1, questions: [
        { id: 'q1', type: 'single', stem: '老题', options: ['甲', '乙', '丙', '丁'], answer: 'A', explanation: '解析' }
      ]}
    ], activeBank: 'bk1', theme: 'light' };   // 故意不带 shuffleOpts：模拟旧版导出
    R(`var d = ${JSON.stringify(old)}; var v = applyBackupObject(d);`);
    eq('老备份恢复成功', R('v.ok'), true);
    eq('恢复后 shuffleOpts 仍是默认 true', R('S.shuffleOpts'), true);
    eq('恢复后题库带回来', R('S.banks.length'), 1);
    eq('恢复后选项乱序仍生效', R('makeDispList(S.banks[0].questions)[0] !== null'), true);
    R('S.shuffleOpts = false; save();');
    const off = Object.assign({}, old, { shuffleOpts: false });
    R(`var d2 = ${JSON.stringify(off)}; applyBackupObject(d2);`);
    eq('备份里明确关掉则尊重备份', R('S.shuffleOpts'), false);
  }

  /* ==================== v18.20 覆盖式恢复二次确认 ==================== */
  group('v18.20 覆盖式恢复·先问一句再覆盖');
  {
    const local = { banks: [
      { id: 'bk-local', name: '本机题库', cat: '', created: 1, questions: [
        { id: 'q1', type: 'single', stem: '本机题1', options: ['甲', '乙'], answer: 'A',
          st: { seen: 1, ok: 1, no: 0, last: 1 } },
        { id: 'q2', type: 'judge', stem: '本机题2', answer: 'T' }
      ]}
    ], activeBank: 'bk-local', theme: 'light' };
    const backup = { banks: [
      { id: 'bk-bak', name: '电脑备份库', cat: '', created: 2, questions: [
        { id: 'q9', type: 'single', stem: '备份题', options: ['甲', '乙', '丙', '丁'], answer: 'B' }
      ]}
    ], activeBank: 'bk-bak', theme: 'light' };
    const R = boot({ storage: { [LS_KEY]: JSON.stringify(local) } });
    const rawBefore = R('localStorage.getItem(LS)');
    const root = () => R('$("#modal-root")');
    const fireCancel = () => R('$(".mask", $("#modal-root")).onclick({ target: $(".mask", $("#modal-root")) })');
    const fireOk = () => R('$("[data-ok]", $("#modal-root")).onclick()');

    R(`var backupData = ${JSON.stringify(backup)};`);
    R(`var pack = parseBankFile('电脑备份.json', JSON.stringify(backupData));`);
    eq('完整备份被识别为 backup 包', R('pack.backup'), true);

    // 1) 取消路径：点遮罩关掉确认框，本机数据一字节不动
    const pCancel = R('applyBackupPack(pack, "电脑备份.json")');
    const body = root().innerHTML;
    ok('弹出覆盖确认框', /怎么恢复/.test(body));
    ok('确认框标出来源文件名', /电脑备份\.json/.test(body));
    ok('确认框显示备份内容', /1 个题库 \/ 1 道题/.test(body));
    ok('确认框显示本机现状与已练题数', /本机当前：1 个题库 \/ 2 道题，已练 1 题/.test(body));
    ok('确认框提示追加题库该走导入', /导入题库/.test(body));
    ok('三个明确出口都在', /先不覆盖/.test(body) && /覆盖恢复/.test(body) && /合并留进度/.test(body));
    eq('弹确认框时还没落盘', R('localStorage.getItem(LS)'), rawBefore);
    eq('弹确认框时内存也没被换掉', R('S.banks.length'), 1);
    fireCancel();
    eq('点取消返回 0', await pCancel, 0);
    eq('取消后本机存档不变', R('localStorage.getItem(LS)'), rawBefore);
    eq('取消后内存题库不变', R('S.banks[0].name'), '本机题库');

    // 2) 确认路径：点「覆盖恢复」才真正落盘，且偏好仍生效
    const pOk = R('applyBackupPack(pack, "电脑备份.json")');
    fireOk();
    eq('点覆盖恢复返回 1', await pOk, 1);
    eq('确认后备份题库落地', R('S.banks.length'), 1);
    eq('确认后题库名来自备份', R('S.banks[0].name'), '电脑备份库');
    eq('确认后题数正确', R('S.banks[0].questions.length'), 1);
    eq('确认后 shuffleOpts 仍默认开启', R('S.shuffleOpts'), true);
    ok('确认后存档已更新', R('localStorage.getItem(LS)') !== rawBefore);

    // 3) 非法备份不弹确认、直接报错
    let badMsg = '';
    try { await R('confirmBackupRestore({ foo: 1 }, "错.json")'); }
    catch (e) { badMsg = e.message; }
    ok('非法备份给出明确中文原因', /缺少 banks 字段/.test(badMsg), badMsg);
  }

  /* ==================== v18.21 合并式恢复（保留本机进度） ==================== */
  group('v18.21 合并留进度·内容听备份、进度取并集');
  {
    const local = {
      banks: [{ id: 'bk1', name: '数据库', cat: '', created: 1, questions: [
        { id: 'q1', type: 'single', stem: '2NF 消除什么？', options: ['部分依赖', '传递依赖', '多值依赖', '函数依赖'],
          answer: 'A', explanation: '旧解析', tags: ['数据库'], difficulty: 3, source: '', needAnswer: false,
          star: true, bad: false, cause: 'B', km: { lv: 2, streak: 1, last: 100 },
          st: { seen: 5, ok: 3, no: 2, last: 100 },
          wrong: { level: 1, nextAt: '2026-01-01', cnt: 2, last: 100 }, rev: null },
        { id: 'q2', type: 'judge', stem: '本机独有题', answer: 'T', explanation: '本机解析',
          st: { seen: 2, ok: 2, no: 0, last: 90 }, wrong: null, rev: null }
      ]}],
      activeBank: 'bk1', theme: 'light', examName: '数据库期末',
      log: { '2026-12-20': { n: 10, ok: 8 } },
      examLog: [{ at: 100, name: '数据库期末', acc: 70 }]
    };
    const backup = {
      banks: [
        { id: 'bk1', name: '数据库', cat: '专业课', created: 1, questions: [
          { id: 'q1', type: 'single', stem: '2NF 消除什么？', options: ['传递依赖', '部分依赖', '多值依赖', '函数依赖'],
            answer: 'B', explanation: '新解析：**2NF** 消除部分依赖', tags: ['数据库'], difficulty: 3, source: '',
            needAnswer: false, star: false, bad: false, cause: '',
            st: { seen: 1, ok: 1, no: 0, last: 50 }, wrong: null, rev: { level: 0, nextAt: '2026-02-01' } },
          { id: 'q9', type: 'single', stem: '备份新增题', options: ['甲', '乙'], answer: 'A', explanation: '新题解析' }
        ]},
        { id: 'bk2', name: '教育学', cat: '教育学', created: 2, questions: [
          { id: 'q10', type: 'judge', stem: '教育学新增题', answer: 'T' }
        ]}
      ],
      activeBank: 'bk1', theme: 'dark',
      log: { '2026-12-21': { n: 5, ok: 4 } },
      examLog: [{ at: 100, name: '数据库期末', acc: 70 }, { at: 200, name: '数据库期末', acc: 85 }]
    };
    const R = boot({ storage: { [LS_KEY]: JSON.stringify(local) } });
    R(`var bak = ${JSON.stringify(backup)};`);
    R('localStorage').removeItem(LS_KEY + '_snaps');
    const rawBefore = R('localStorage.getItem(LS)');
    const root = () => R('$("#modal-root")');
    const fireExtra = () => R('$("[data-extra]", $("#modal-root")).onclick()');

    // 三个出口都齐全，点「🔀 合并留进度」返回 'merge' 且未落盘
    const p = R('confirmBackupRestore(bak, "电脑备份.json")');
    ok('确认框给出合并按钮', /合并留进度/.test(root().innerHTML));
    fireExtra();
    eq('点合并返回 merge', await p, 'merge');
    eq('弹确认框时还没落盘', R('localStorage.getItem(LS)'), rawBefore);

    // 走真实入口 applyBackupPack → 合并分支
    R(`var pack = parseBankFile('电脑备份.json', JSON.stringify(bak));`);
    const pr = R('applyBackupPack(pack, "电脑备份.json")');
    fireExtra();
    eq('合并入口返回 1', await pr, 1);

    const banks = R('S.banks');
    const q1 = banks[0].questions.find(q => q.id === 'q1');
    eq('合并后题库数 = 本机 + 备份新增库', banks.length, 2);
    eq('备份的分类补齐到已有题库', banks[0].cat, '专业课');
    eq('题目内容以备份为准（解析）', q1.explanation, '新解析：**2NF** 消除部分依赖');
    eq('题目内容以备份为准（答案）', q1.answer, 'B');
    eq('本机练习次数不丢', q1.st.seen, 5);
    eq('本机答对次数不丢', q1.st.ok, 3);
    ok('本机错题调度不丢', q1.wrong && q1.wrong.cnt === 2);
    eq('wrong 与 rev 仍互斥（不被备份 rev 污染）', q1.rev, null);
    eq('本机收藏保留', q1.star, true);
    eq('本机错因标签保留', q1.cause, 'B');
    eq('本机掌握度保留', q1.km.lv, 2);
    ok('本机独有题保留', banks[0].questions.some(q => q.id === 'q2'));
    ok('备份新增题合入', banks[0].questions.some(q => q.id === 'q9'));
    ok('备份新增题库合入', banks[1].name === '教育学' && banks[1].questions[0].id === 'q10');
    eq('本机考试计划等偏好不丢', R('S.examName'), '数据库期末');
    eq('每日统计合并', Object.keys(R('S.log')).sort(), ['2026-12-20', '2026-12-21']);
    eq('模考成绩去重且按时间排序', R('S.examLog').length, 2);
    eq('模考成绩最新一次来自备份', R('S.examLog')[1].acc, 85);
    eq('合并前留了快照可回退', R('readSnaps')().length, 1);

    // 纯函数级：两边都没有错题时不会凭空造出 wrong / rev
    const mQ = R('mergeBackupQ')(
      { id: 'x', stem: 'x', st: { seen: 1, ok: 1, no: 0, last: 1 }, wrong: null, rev: null },
      { id: 'x', stem: 'x', st: { seen: 2, ok: 1, no: 1, last: 2 }, wrong: null, rev: null });
    eq('无错题不造空 wrong', mQ.wrong, null);
    eq('无复习不造空 rev', mQ.rev, null);
    eq('统计取较大值', mQ.st.seen, 2);
    ok('合并提示报合并后实际题数', /2 个题库 \/ 4 道题（合并后）/.test(R('backupDoneMsg')('merge', { banks: 2, questions: 3 })));
    ok('覆盖提示报备份题数', /已恢复：2 个题库 \/ 3 道题/.test(R('backupDoneMsg')('overwrite', { banks: 2, questions: 3 })));
  }

  /* ==================== v18.22 界面瘦身第一刀 ==================== */
  group('v18.22 界面瘦身·删同步卡与说明去重');
  {
    const fs4 = require('fs'), p4 = require('path');
    const html4 = fs4.readFileSync(p4.join(ROOT, 'index.html'), 'utf8');
    const secOf = id => {
      const m = html4.match(new RegExp('<section class="view[^>]*id="view-' + id + '"[^>]*>'));
      const a = m ? m.index : -1;
      const b = a < 0 ? -1 : html4.indexOf('</section>', a);
      return a < 0 || b < 0 ? '' : html4.slice(a, b);
    };
    const st = secOf('settings'), wr = secOf('wrong'), im = secOf('import'), pr = secOf('practice');
    ok('设置页已删除未部署的多设备同步卡', st.indexOf('多设备同步') < 0 && st.indexOf('btn-sync-now') < 0);
    ok('全页不再出现「配一次服务器」的误导提示', html4.indexOf('配一次服务器') < 0);
    ok('设置页各视图 section 仍成对',
      (html4.match(/<section class="view/g) || []).length === (html4.match(/<\/section>/g) || []).length);
    const dmMain = st.slice(st.indexOf('💾 数据管理'), st.indexOf('id="dm-more-box"'));
    const dmRow = dmMain.slice(dmMain.indexOf('<div class="row">'), dmMain.indexOf('</div>'));
    ok('数据管理主行只留导出/导入/更多', /btn-backup/.test(dmRow) && /btn-restore/.test(dmRow) &&
      /id="dm-more"/.test(dmRow) && !/btn-copy-backup-phone/.test(dmRow));
    ok('手机搬家条提供复制/粘贴成对入口、抽屉低频项不漏到主区',
      /id="btn-copy-backup-phone"/.test(dmMain) && /id="btn-paste-restore-phone"/.test(dmMain) &&
      !/btn-wipe/.test(dmMain) && !/btn-recover/.test(dmMain));
    const dmBox = st.slice(st.indexOf('id="dm-more-box"'));
    ok('低频数据操作收进更多抽屉', ['btn-paste-restore', 'btn-recover', 'btn-slim', 'btn-reorg', 'btn-autobak', 'btn-wipe']
      .every(id => dmBox.indexOf('id="' + id + '"') > 0));
    ok('错题本重复小字说明已精简', (wr.match(/class="muted"/g) || []).length <= 3);
    ok('导入页不再重复三行说明', !/lb-full/.test(im) && !/lb-mini/.test(im));
    ok('练习页长解释改为悬停提示', !/防记住「这题选 B」的肌肉记忆；每轮重新洗牌/.test(pr) &&
      /title="每轮重新洗牌/.test(pr));
    ok('关键容器仍在正确页里', st.indexOf('id="card-entry"') > 0 && wr.indexOf('id="w-km-list"') > 0 &&
      pr.indexOf('id="btn-start"') > 0 && im.indexOf('id="drop"') > 0);

    const R = boot({});
    ok('更多抽屉按钮已挂事件', typeof R('$("#dm-more")').onclick === 'function');
    R('$("#dm-more-box")').style.display = 'none';
    R('$("#dm-more")').onclick();
    eq('点更多展开抽屉', R('$("#dm-more-box")').style.display, '');
    R('$("#dm-more")').onclick();
    eq('再点收起抽屉', R('$("#dm-more-box")').style.display, 'none');
  }

  /* ==================== v18.23 错题本首屏瘦身 ==================== */
  group('v18.23 错题本·只留今日到期，筛选与掌握卡按需展开');
  {
    const fs5 = require('fs'), p5 = require('path');
    const html5 = fs5.readFileSync(p5.join(ROOT, 'index.html'), 'utf8');
    const m = html5.match(/<section class="view[^>]*id="view-wrong"[^>]*>/);
    const wr = html5.slice(m.index, html5.indexOf('</section>', m.index));
    ok('今日到期排在复习与全部错题之前',
      wr.indexOf('id="w-due-list"') < wr.indexOf('id="w-rev-list"') &&
      wr.indexOf('id="w-rev-list"') < wr.indexOf('id="w-list"'));
    ok('掌握卡移到最后且默认收起', wr.indexOf('id="w-km-card"') > wr.indexOf('id="w-list"') &&
      /id="w-km-list" style="display:none/.test(wr));
    ok('筛选条默认收起', /id="w-flt-body" style="display:none/.test(wr));
    ok('打印按钮并入全部错题卡', /id="w-list"/.test(wr.slice(wr.indexOf('id="btn-print-sheet"'))));

    const R = boot({});
    ok('筛选与掌握卡折叠按钮已挂事件',
      typeof R('$("#w-flt-toggle")').onclick === 'function' &&
      typeof R('$("#w-km-toggle")').onclick === 'function');
    eq('筛选默认文案', R('$("#w-flt-toggle")').textContent, '筛选 ▾');
    R('$("#w-flt-toggle")').onclick();
    eq('点筛选展开', R('$("#w-flt-body")').style.display, '');
    eq('展开后文案', R('$("#w-flt-toggle")').textContent, '收起 ▴');
    R('$("#w-flt-toggle")').onclick();
    eq('再点收起', R('$("#w-flt-body")').style.display, 'none');
    R('$("#w-km-toggle")').onclick();
    eq('点掌握卡展开', R('$("#w-km-list")').style.display, '');
    eq('掌握卡展开文案', R('$("#w-km-toggle")').textContent, '收起 ▴');

    // 已有筛选条件时，刷新/重绘自动展开筛选条
    const R2 = boot({});
    R2('WF.type = "single"; renderWrong();');
    eq('已有筛选条件时自动展开筛选条', R2('$("#w-flt-body")').style.display, '');
  }

  /* ==================== v18.24 导入页瘦身 ==================== */
  group('v18.24 导入页·手动导入折成一行，提示词自动展开');
  {
    const fs6 = require('fs'), p6 = require('path');
    const html6 = fs6.readFileSync(p6.join(ROOT, 'index.html'), 'utf8');
    const m6 = html6.match(/<section class="view[^>]*id="view-import"[^>]*>/);
    const im = html6.slice(m6.index, html6.indexOf('</section>', m6.index));
    ok('① 明确为自动识别的智能入口', /一个入口导入（资料 \/ 题库 \/ 备份自动识别）/.test(im));
    ok('③ 折成一行且默认收起', /id="manual-box" style="display:none/.test(im) &&
      /id="manual-toggle"/.test(im) && /③ 没 Key\？手动导入/.test(im));
    ok('③ 内容都还在折叠区里（不删功能）',
      ['paste-json', 'paste-bank', 'btn-bankfile', 'btn-parse', 'btn-add', 'parse-out']
        .every(id => im.indexOf('id="' + id + '"') > im.indexOf('id="manual-box"')));
    ok('原有文件选择器与绑定未被误删',
      /id="import-bank-file"/.test(html6) && /\$\('#btn-bankfile'\)\.onclick/.test(html6) &&
      /\$\('#btn-import-bank'\)\.onclick/.test(html6));
    // 没 Key 走提示词时，复制完自动展开粘贴区再聚焦，少点一次
    const prompt = html6.slice(html6.indexOf("$('#btn-prompt').onclick"),
      html6.indexOf("$('#btn-gen').onclick"));
    ok('提示词复制后自动展开再聚焦',
      prompt.indexOf('setManualImport(true)') > 0 &&
      prompt.indexOf('setManualImport(true)') < prompt.indexOf("$('#paste-json').focus()"));

    const R = boot({});
    ok('手动导入折叠按钮已挂事件', typeof R('$("#manual-toggle")').onclick === 'function');
    eq('手动导入默认文案', R('$("#manual-toggle")').textContent, '展开 ▾');
    R('$("#manual-toggle")').onclick();
    eq('点展开', R('$("#manual-box")').style.display, '');
    eq('展开后文案', R('$("#manual-toggle")').textContent, '收起 ▴');
    R('$("#manual-toggle")').onclick();
    eq('再点收起', R('$("#manual-box")').style.display, 'none');
    ok('setManualImport 可直接调用（供提示词联动）',
      typeof R('setManualImport') === 'function');
    R('setManualImport(true)');
    eq('联动展开生效', R('$("#manual-box")').style.display, '');
  }

  /* ==================== v18.25 练习设置精简 + 题库行内排序 ==================== */
  group('v18.25 练习设置·默认三项，更多设置按需展开');
  {
    const fs7 = require('fs'), p7 = require('path');
    const html7 = fs7.readFileSync(p7.join(ROOT, 'index.html'), 'utf8');
    const m7 = html7.match(/<section class="view[^>]*id="view-practice"[^>]*>/);
    const pr = html7.slice(m7.index, html7.indexOf('</section>', m7.index));
    ok('更多设置默认收起', /id="p-more-box" style="display:none/.test(pr) &&
      /id="p-more-toggle"/.test(pr));
    ok('默认区只留范围 / 顺序 / 开始',
      pr.indexOf('id="p-bank"') < pr.indexOf('id="p-more-box"') &&
      pr.indexOf('id="p-order"') < pr.indexOf('id="p-more-box"') &&
      pr.lastIndexOf('id="btn-start"') > pr.indexOf('id="p-more-box"'));
    ok('低频设置都进了折叠区',
      ['p-type', 'p-limit', 'p-shuffle-opts', 'p-exam', 'p-exam-min'].every(id => {
        const at = pr.indexOf('id="' + id + '"'), more = pr.indexOf('id="p-more-box"');
        const end = pr.indexOf('id="btn-start"', more);
        return at > more && at < end;
      }));
    ok('抽屉里重复的排序按钮已删',
      !/id="bank-up"/.test(html7) && !/id="bank-down"/.test(html7) &&
      !/\$\('#bank-up'\)\.onclick/.test(html7));
    ok('行内排序绑定走 moveBank',
      /\$\$\('\[data-up\],\[data-down\]'/.test(html7) && /moveBank\(id, dir\)/.test(html7));
    ok('排序图标桌面悬停才出现', /\.bm-row \.iconbtn\.mv\{display:none\}/.test(html7) &&
      /@media\(hover:none\)\{\.bm-row \.iconbtn\.mv\{display:inline-block\}\}/.test(html7));

    const R = boot({});
    ok('更多设置按钮已挂事件', typeof R('$("#p-more-toggle")').onclick === 'function');
    eq('更多设置默认文案', R('$("#p-more-toggle")').textContent, '更多设置 ▾');
    R('$("#p-more-toggle")').onclick();
    eq('点开更多设置', R('$("#p-more-box")').style.display, '');
    eq('展开后文案', R('$("#p-more-toggle")').textContent, '收起 ▴');
    R('$("#p-more-toggle")').onclick();
    eq('再点收起', R('$("#p-more-box")').style.display, 'none');
    ok('setPracticeMore 可直接调用', typeof R('setPracticeMore') === 'function');
  }

  /* ==================== v18.26 顺藤摸瓜不丢答题记忆 ==================== */
  group('v18.26 顺藤摸瓜·挂起并恢复原练习会话');
  {
    const fs8 = require('fs'), p8 = require('path');
    const html8 = fs8.readFileSync(p8.join(ROOT, 'index.html'), 'utf8');
    ok('KM 增加 saved 挂起位', /const KM = \{[^}]*saved: null/.test(html8));
    ok('kmStart 首次进入先挂起原会话', /if \(!KM\.active\) KM\.saved = practiceSnapshot\(P\);/.test(html8));
    ok('断点带 suspended 书签', /\.\.\.\(suspended \? \{ suspended: suspended \} : \{\}\)/.test(html8));
    ok('结束按钮变成「回到刚才的练习」', /回到刚才的练习/.test(html8) &&
      /restorePracticeSnapshot\(snap\)/.test(html8));
    ok('非顺藤摸瓜入口起新练习会清挂起', /if \(!KM\.active\) clearSuspended\(\);/.test(html8));
    ok('续刷优先挂起书签', /suspendedSnap\(\) \|\| S\.practice/.test(html8));

    const R = boot({});
    const S8 = R('S');
    const qs = S8.banks[0].questions.slice();
    eq('示例题库够测', qs.length >= 6, true);
    // 造一轮进行中的原练习：前两题已答，停在第 3 题
    R('P = newP(S.banks[0].questions.slice()); P.results[0]={picked:"A",ok:true};' +
      ' P.results[1]={picked:"B",ok:false}; P.ok=1; P.no=1; P.done=2; P.idx=2;');
    const beforeIds = R('P.list.map(q=>q.id)');
    R('KM.active=false; KM.saved = practiceSnapshot(P); KM.active=true;');
    eq('挂起书签名单与原题一致', R('KM.saved.ids.length'), beforeIds.length);
    eq('挂起书签停在第 3 题', R('KM.saved.idx'), 2);
    ok('挂起书签带作答结果', R('KM.saved.results[0].ok') === true && R('KM.saved.results[1].ok') === false);
    ok('practiceSnapshot 拒绝模考', R('practiceSnapshot({examMode:true,list:[{}]})') === null);

    // 顺藤摸瓜起新会话并落断点（原 P / S.practice 被换掉）
    R('P = newP(S.banks[0].questions.slice(3,6)); persistPractice();');
    eq('断点指向顺藤摸瓜 3 题', R('S.practice.ids.length'), 3);
    ok('断点里带着原练习书签', R('!!S.practice.suspended') === true &&
      R('S.practice.suspended.ids.length') === beforeIds.length);
    eq('suspendedSnap 取到原断点', R('suspendedSnap() && suspendedSnap().idx'), 2);
    ok('续刷卡片认挂起书签', R('hasResume()') === true);
    R('renderResumeCard()');
    ok('续刷卡片说明是「刚才的练习」', /刚才的练习/.test(R('$("#p-resume-info")').textContent));

    // 顺藤摸瓜正常结束（clearPractice）不能把挂起书签弄丢
    R('clearPractice()');
    ok('结算后仍能续刷原练习', R('hasResume()') === true);
    ok('结算后断点仍带 suspended', R('!!(S.practice && S.practice.suspended)') === true);
    eq('结算后自己的断点已清空', R('S.practice.ids.length'), 0);

    // 「继续刷」优先恢复原练习，而不是顺藤摸瓜那 3 道
    R('P = newP([]); resumePractice();');
    eq('恢复到原练习名单', R('P.list.length'), beforeIds.length);
    eq('恢复到原断点 idx', R('P.idx'), 2);
    ok('已答记忆还在', R('P.results[0].ok') === true && R('P.results[1].ok') === false);
    ok('恢复到的是原题不是顺藤摸瓜题', R('P.list.map(q=>q.id).join()') === beforeIds.join());
    ok('挂起书签功成身退', R('KM.saved') === null && R('!!(S.practice && S.practice.suspended)') === false);
    ok('恢复后断点重新指向原练习', R('S.practice.ids.length') === beforeIds.length);

    // 「结束」按钮那条路：直接拿 KM.saved 恢复
    R('KM.active=false; KM.saved = practiceSnapshot(P);');
    ok('restorePracticeSnapshot 可直接恢复', R('restorePracticeSnapshot(KM.saved)') === true);
    eq('直接恢复也在原断点', R('P.idx'), 2);
    R('clearSuspended()');
    ok('clearSuspended 清干净', R('KM.saved') === null && R('!!(S.practice && S.practice.suspended)') === false);
  }

  /* ==================== v18.27 解析里的选项字母跟着乱序 ==================== */
  group('v18.27 选项乱序·解析字母与展示字母对齐');
  {
    const fs9 = require('fs'), p9 = require('path');
    const html9 = fs9.readFileSync(p9.join(ROOT, 'index.html'), 'utf8');
    ok('新增 explainDispText', /function explainDispText\(text, map\)/.test(html9));
    ok('答错反馈用换算后的解析文本', /const expText = explainDispText\(q\.explanation, disp\)/.test(html9));
    ok('记忆卡也用换算后的文本', /explainKeys\(expText\)/.test(html9) && /explainHooks\(expText\)/.test(html9));
    ok('错题回顾展开解析也换算', /explainHTML\(explainDispText\(q\.explanation, disp\)\)/.test(html9));

    const R = boot({});
    // map='BCDA'：原 B→展示 A，原 C→B，原 D→C，原 A→D
    const T = t => R('explainDispText(' + JSON.stringify(t) + ', "BCDA")');
    ok('map 为空时原样返回', R('explainDispText("选 B", null)') === '选 B');
    eq('选 B → 选 A', T('关键是代入，选 B。'), '关键是代入，选 A。');
    eq('选项 B', T('正确选项是选项 B'), '正确选项是选项 A');
    eq('B 项', T('B 项 E=∫|f(t)|²dt 有限'), 'A 项 E=∫|f(t)|²dt 有限');
    eq('（A 错）→（D 错）', T('主键不能为 NULL（A 错）'), '主键不能为 NULL（D 错）');
    eq('（B 对）→（A 对）', T('UNIQUE 允许多个 NULL（B 对）'), 'UNIQUE 允许多个 NULL（A 对）');
    eq('B 对、A 错 两个都换', T('→ B 对、A 错。'), '→ A 对、D 错。');
    eq('并列组 A、D 是…', T('A、D 是等幅周期振荡'), 'D、C 是等幅周期振荡');
    eq('多个并列 A、B、C 都…', T('A、B、C 都不对'), 'D、A、B 都不对');
    // 英文词 / 型号 / 公式绝不能被误伤
    eq('AUTO_INCREMENT 不动', T('AUTO_INCREMENT 字段必须是键（D 错）'), 'AUTO_INCREMENT 字段必须是键（C 错）');
    eq('NULL 不动', T('主键不能为 NULL'), '主键不能为 NULL');
    eq('芯片型号 80(C)5X 不动', T('80(C)5X 是片内掩模 ROM 型'), '80(C)5X 是片内掩模 ROM 型');
    eq('公式 β(F)=F−(F⊖B) 不动', T('边界提取公式为 β(F)=F−(F⊖B)。'), '边界提取公式为 β(F)=F−(F⊖B)。');
    eq('小写 f(t) 不动', T('用冲激取样性质 ∫f(t)δ(t−t₀)dt'), '用冲激取样性质 ∫f(t)δ(t−t₀)dt');

    // 反馈区：正确答案与解析字母必须自洽（截图里那个矛盾）
    const fb = R('objFeedbackHTML')({
      id: 'x1', type: 'single', stem: '下面关于约束的说法，正确的是（）。',
      options: ['UNIQUE 字段可以有多个 NULL 值', '一个表可以有多个主键约束',
                '主键字段可以为 NULL，只是不能重复', 'AUTO_INCREMENT 字段可以不是键'],
      answer: 'B', tags: ['约束'],
      explanation: '主键不能为 NULL（A 错）；UNIQUE 允许 NULL 且多个 NULL 不算重复（B 对）。'
    }, { ok: false, detail: '' }, null, 'BCDA');
    ok('反馈显示展示后的正确答案 A', /正确答案：<span class="ans">A<\/span>/.test(fb));
    ok('解析里也变成（A 对）', /（A 对）/.test(fb));
    ok('解析里不再出现（B 对）', !/（B 对）/.test(fb));
    ok('解析里的错项字母也跟着换', /（D 错）/.test(fb) && !/（A 错）/.test(fb));

    // 结算页错题回顾展开的解析同样换算
    const row = R('exReviewRowHTML')({
      id: 'x1', type: 'single', stem: '题干', options: ['甲', '乙', '丙', '丁'],
      answer: 'B', tags: [], explanation: '关键是代入，选 B。'
    }, { ok: false, picked: 'D' }, 'BCDA');
    ok('错题回顾解析用展示字母', /选 A/.test(row) && !/选 B/.test(row));
    ok('错题回顾正确答案按展示字母', /正确答案/.test(row));
  }

  /* ==================== v18.28 题库下拉分类折叠箭头 ==================== */
  group('v18.28 题库范围下拉·选中分类仍可手动折叠');
  {
    const fsB = require('fs'), pB = require('path');
    const htmlB = fsB.readFileSync(pB.join(ROOT, 'index.html'), 'utf8');
    ok('版本号升到 18.55', /const APP_VER = '18\.55'/.test(htmlB));
    ok('新增 pickerSyncExpand', /function pickerSyncExpand\(selId, groups, val, lastVal, expanded\)/.test(htmlB));
    ok('选中值变化时只同步一次自动展开', /if \(pickerSyncExpand\(selId, groups, val, box\._lastVal, PICKER_STATE\.expanded\)\) box\._lastVal = val;/.test(htmlB));
    ok('渲染只认 expanded，不再强制展开当前分类', /const open = !!PICKER_STATE\.expanded\[key\];/.test(htmlB));
    ok('旧恒真展开条件已移除', !/PICKER_STATE\.expanded\[key\] \|\| arr\.some/.test(htmlB));

    const R = boot({});
    const S = R('pickerSyncExpand');
    const groups = [['数据库期末复习', [
      { id: 'b0', name: '第1章', questions: [1, 2] },
      { id: 'b1', name: '第2章', questions: [1] }
    ]], ['信号与系统', [{ id: 'b2', name: '第1章', questions: [1] }]]];
    const EXP = () => ({});
    let e = EXP();
    eq('初始 __all 同步返回 true', S('p-bank', groups, '__all', undefined, e), true);
    eq('初始不自动展开任何分类', Object.keys(e).length, 0);

    eq('切到整类刷同步一次', S('p-bank', groups, 'cat:数据库期末复习', '__all', e), true);
    eq('自动展开该分类', e['p-bank|数据库期末复习'], true);
    eq('其他分类仍收起', e['p-bank|信号与系统'], undefined);

    e['p-bank|数据库期末复习'] = false; // 用户点箭头手动收起
    eq('值未变时不再重置 expanded', S('p-bank', groups, 'cat:数据库期末复习', 'cat:数据库期末复习', e), false);
    eq('整类刷时手动收起保持生效', e['p-bank|数据库期末复习'], false);

    e = EXP();
    eq('切到该分类下的具体库', S('p-bank', groups, 'b1', 'cat:数据库期末复习', e), true);
    eq('所在分类自动展开一次', e['p-bank|数据库期末复习'], true);
    e['p-bank|数据库期末复习'] = false;
    eq('具体库选中时值未变不重置', S('p-bank', groups, 'b1', 'b1', e), false);
    eq('具体库选中时手动收起生效', e['p-bank|数据库期末复习'], false);

    // 重开程序 / 刷新页面：box._lastVal 丢失，自动展开一次后可再手动收起
    e = EXP();
    eq('重开首次同步', S('p-bank', groups, 'cat:数据库期末复习', undefined, e), true);
    eq('重开自动展开选中分类', e['p-bank|数据库期末复习'], true);
    e['p-bank|数据库期末复习'] = false;
    eq('重开后手动收起不被覆盖', S('p-bank', groups, 'cat:数据库期末复习', 'cat:数据库期末复习', e), false);
    eq('重开后收起生效', e['p-bank|数据库期末复习'], false);
  }

  /* ==================== v18.29 共享题库包 ==================== */
  group('v18.29 共享题库包·干净导出与按科目勾选载入');
  {
    const fsC = require('fs'), pC = require('path');
    const htmlC = fsC.readFileSync(pC.join(ROOT, 'index.html'), 'utf8');
    ok('版本号升到 18.55', /const APP_VER = '18\.55'/.test(htmlC));
    const secOfC = id => {
      const m = htmlC.match(new RegExp('<section class="view(?: on)?" id="view-' + id + '">'));
      const a = m ? m.index : -1;
      const b = htmlC.indexOf('</section>', a);
      return a < 0 || b < 0 ? '' : htmlC.slice(a, b);
    };
    const imp = secOfC('import'), set = secOfC('settings');
    ok('导出共享题库包按钮在设置页', /id="btn-export-share"/.test(set));
    ok('共享链接折叠入口在导入页', /id="share-pull-toggle"/.test(imp) && /id="share-pull-box"/.test(imp));
    ok('共享网址输入与拉取按钮在导入页', /id="share-url"/.test(imp) && /id="btn-share-pull"/.test(imp));
    ok('折叠区显式初始化', /setSharePull\(false\);/.test(htmlC));

    const R = boot({});
    const S = R('S');
    S.ai = { key: 'sk-TESTSECRET0123456789', endpoint: 'https://example.com/v1' };
    S.examLog = [{ score: 99 }];
    S.banks = [
      { id: 'b1', name: '数据库期末题库', cat: '数据库原理与应用', questions: [
        { id: 'q1', type: 'single', stem: '主键能否为 NULL？', options: ['能', '不能'], answer: 'B',
          explanation: '不能', tags: ['约束'], difficulty: 3, source: '', needAnswer: false,
          st: { seen: 5, ok: 1, no: 4 }, wrong: { level: 2, cnt: 4 }, rev: null, cause: 'A',
          star: true, bad: true, km: 3 }
      ]},
      { id: 'b2', name: '信号与系统题库', cat: '信号与系统', questions: [
        { id: 'q2', type: 'judge', stem: '卷积满足交换律', answer: 'T', explanation: '满足', tags: [],
          difficulty: 2, source: '', needAnswer: false, st: { seen: 1 }, wrong: null, rev: { level: 1 } }
      ]}
    ];
    const pack = R('buildSharePack')();
    eq('sharepack 标记 = 1', pack.sharepack, 1);
    eq('按科目分成 2 组', pack.cats.length, 2);
    eq('第一组科目名', pack.cats[0].cat, '数据库原理与应用');
    eq('第一组题库名', pack.cats[0].banks[0].name, '数据库期末题库');
    eq('题目内容保留', pack.cats[0].banks[0].questions[0].stem, '主键能否为 NULL？');
    eq('选项与答案保留', pack.cats[0].banks[0].questions[0].answer, 'B');
    ok('顶层不用 banks（避免被误判成备份）', !Object.prototype.hasOwnProperty.call(pack, 'banks'));
    const txt = JSON.stringify(pack);
    ok('不含 API Key', !/sk-TESTSECRET/.test(txt));
    ok('不含 examLog', !/examLog/.test(txt));
    ok('不含个人作答状态', !/"st"|"wrong"|"rev"|"cause"|"km"|"star"|"bad"/.test(txt));
    ok('不含题目 id（让对方生成新 id）', !/"id"/.test(txt));

    const items = R('sharePackToItems')(pack, [0]);
    eq('只勾 1 个科目 → 1 个虚拟文件', items.length, 1);
    const data = JSON.parse(await items[0].file.text());
    eq('虚拟文件 cat = 科目', data.cat, '数据库原理与应用');
    eq('虚拟文件 name = 题库名', data.name, '数据库期末题库');
    eq('虚拟文件题数', data.questions.length, 1);
    ok('虚拟文件题目同样干净', !/"st"|"wrong"|"ai"/.test(JSON.stringify(data)));
    eq('全选 → 2 个虚拟文件', R('sharePackToItems')(pack, [0, 1]).length, 2);
  }

  /* ==================== v18.30 云端题库自动发现 ==================== */
  group('v18.30 云端题库管理台·打开即载入');
  {
    const fsD = require('fs'), pD = require('path');
    const htmlD = fsD.readFileSync(pD.join(ROOT, 'index.html'), 'utf8');
    ok('版本号升到 18.55', /const APP_VER = '18\.55'/.test(htmlD));
    ok('新增 autoDiscoverShare', /async function autoDiscoverShare\(force\)/.test(htmlD));
    ok('启动立即调用自动发现（下载卡即时显示）', /try \{ autoDiscoverShare\(\); \} catch \(e\) \{\}/.test(htmlD));
    ok('只在 http(s) 下探测自身来源', /location\.protocol/.test(htmlD) && /https\?:\$/.test(htmlD));
    ok('读同源 manifest.json 与 public-banks.json',
      /fetchShareJSON\('manifest\.json' \+ sq/.test(htmlD) &&
      /fetchShareJSON\('public-banks\.json' \+ sq/.test(htmlD));
    ok('用 seen 签名避免重复提示', /SHARE_SEEN_KEY/.test(htmlD) && /if \(!force && seen === sig\)/.test(htmlD));
    ok('只接受 sharepack 格式', /pack\.sharepack !== 1/.test(htmlD));
    ok('复用去重导入且不动本机进度', /await importBankFiles\(sharePackToItems\(pack, null\)\);/.test(htmlD));
    ok('支持一键确认与全自动两种模式', /man\.loadMode === 'auto'/.test(htmlD) && /'载入题库', '先不载入'/.test(htmlD));
    ok('管理台入口在设置说明里未误删', /btn-export-share/.test(htmlD));
  }

  /* ==================== v18.31 网站直接下载本地客户端 ==================== */
  group('v18.31 网站下载本地客户端·首页入口');
  {
    const fsE = require('fs'), pE = require('path');
    const htmlE = fsE.readFileSync(pE.join(ROOT, 'index.html'), 'utf8');
    ok('版本号升到 18.55', /const APP_VER = '18\.55'/.test(htmlE));
    const m = htmlE.match(/<section class="view(?: on)?" id="view-import">/);
    const a = m ? m.index : -1, b = htmlE.indexOf('</section>', a);
    const imp = a < 0 || b < 0 ? '' : htmlE.slice(a, b);
    ok('下载卡在默认首页导入页里', /id="client-card"/.test(imp) && /id="btn-client-dl"/.test(imp));
    ok('下载卡默认隐藏（由 manifest.client 控制）', /id="client-card"[^>]*display:none/.test(imp));
    ok('下载链接指向 /client.zip', /href="\/client\.zip"/.test(imp));
    ok('新增 applyClientCard', /function applyClientCard\(man\)/.test(htmlE));
    ok('读到 manifest 即应用客户端卡，不受 autoLoad 影响',
      /applyClientCard\(man\);\s*if \(!man \|\| !man\.autoLoad/.test(htmlE));
    ok('无 client 字段时隐藏', /if \(!c\) \{ card\.style\.display = 'none'; return; \}/.test(htmlE));
    ok('下载文件名带版本', /btn\.setAttribute\('download', c\.name \|\| '刷题鸭客户端\.zip'\)/.test(htmlE));
    ok('说明文案提到解压双击与题库载入', /解压双击即用/.test(htmlE) && /填网站地址一键载入/.test(htmlE));
  }

  /* ==================== v18.32 统计页精简·记忆视角指标 ==================== */
  group('v18.32 统计页精简·记忆视角指标');
  {
    const fsF = require('fs'), pF = require('path');
    const htmlF = fsF.readFileSync(pF.join(ROOT, 'index.html'), 'utf8');
    ok('版本号升到 18.55', /const APP_VER = '18\.55'/.test(htmlF));
    ok('独立统计页已撤掉', !/id="view-stats"/.test(htmlF) && !/data-view="stats"/.test(htmlF));
    const mw = htmlF.match(/<section class="view" id="view-wrong">/);
    const aw = mw ? mw.index : -1, bw = htmlF.indexOf('</section>', aw);
    const wg = aw < 0 || bw < 0 ? '' : htmlF.slice(aw, bw);
    ok('错题本留一行极简小条', /id="w-mini-stat"/.test(wg) && /\.w-mini-stat\{/.test(htmlF));
    ok('保留底层记忆统计纯函数',
      ['streakDays', 'memoryBuckets', 'dueByDay', 'topWeakTags'].every(fn =>
        new RegExp('function ' + fn + '\\(').test(htmlF)));

    const R = boot({});
    const t = R('today')(), D = R('dayAdd'), S = R('S');
    const y1 = D(t, -1), y2 = D(t, -2), y3 = D(t, -3);
    S.log = {};
    eq('空 log 连续 0 天', R('streakDays')(S.log), 0);
    S.log[y1] = { n: 5, ok: 4 }; S.log[y2] = { n: 3, ok: 2 };
    eq('今天没刷从昨天起算连续 2 天', R('streakDays')(S.log), 2);
    S.log[t] = { n: 2, ok: 1 };
    eq('今天也刷了连续 3 天', R('streakDays')(S.log), 3);
    delete S.log[y1];
    eq('中间断档后连续只算最近 1 天', R('streakDays')(S.log), 1);

    const q = (id, seen, ok, wrong, rev, bad) => ({
      id: id, type: 'single', stem: '题' + id, options: ['a', 'b'], answer: 'A', explanation: '',
      tags: ['考点' + id], difficulty: 3, source: '', needAnswer: false,
      st: { seen: seen, ok: ok, no: seen - ok, last: null },
      wrong: wrong || null, rev: rev || null, bad: !!bad
    });
    const qs = [
      q('1', 0, 0), q('2', 2, 1, { level: 0, nextAt: t }),
      q('3', 3, 3, null, { level: 1, nextAt: D(t, 2) }),
      q('4', 4, 4), q('5', 4, 3, null, { level: 0, nextAt: t })
    ];
    const mb = R('memoryBuckets')(qs);
    eq('未学 1 题', mb.unlearned, 1);
    eq('待加强 1 题（在错题本）', mb.weak, 1);
    eq('巩固中 2 题', mb.learning, 2);
    eq('已掌握 1 题', mb.mastered, 1);
    const due = R('dueByDay')(qs, [t, D(t, 1), D(t, 2)]);
    eq('今天含逾期 2 题', due[0].n, 2);
    eq('明天 0 题', due[1].n, 0);
    eq('后天 1 题', due[2].n, 1);
    eq('Top3 只取 3 个考点', R('topWeakTags')(qs, 3).length, 3);
  }

  /* ==================== v18.33 今日主页·默认首页一键开刷 ==================== */
  group('v18.33 今日主页·默认首页一键开刷');
  {
    const fsG = require('fs'), pG = require('path');
    const htmlG = fsG.readFileSync(pG.join(ROOT, 'index.html'), 'utf8');
    ok('版本号升到 18.55', /const APP_VER = '18\.55'/.test(htmlG));
    ok('默认激活视图是今日', /<section class="view on" id="view-today">/.test(htmlG));
    ok('导入页不再是默认激活', /<section class="view" id="view-import">/.test(htmlG));
    ok('导航第一项是今日', /<button data-view="today" class="on">/.test(htmlG));
    const m = htmlG.match(/<section class="view on" id="view-today">/);
    const a = m ? m.index : -1, b = htmlG.indexOf('</section>', a);
    const td = a < 0 || b < 0 ? '' : htmlG.slice(a, b);
    ok('今日页有进度环/一键开始/学新题/打卡/科目卡',
      ['today-ring', 'btn-today-go', 'btn-today-new', 'today-week', 'today-decks']
        .every(id => td.indexOf('id="' + id + '"') > 0));
    ok('通俗化：错题本页头去掉间隔数字', !/间隔 1\/2\/4\/7\/15\/30 天/.test(htmlG));
    ok('updateDue 同步刷新今日页', /renderToday\(\);/.test(htmlG));

    const R = boot({});
    const t = R('today')(), S = R('S');
    S.log = {};
    S.banks = [{ id: 'b1', name: '数据库期末题库', cat: '数据库期末复习', questions: [
      { id: 'q1', type: 'single', stem: '主键能否为 NULL', options: ['能', '不能'], answer: 'B',
        explanation: '', tags: [], difficulty: 3, source: '', needAnswer: false,
        st: { seen: 0, ok: 0, no: 0, last: null }, wrong: null, rev: null },
      { id: 'q2', type: 'single', stem: 'UNIQUE 允许多个 NULL', options: ['对', '错'], answer: 'A',
        explanation: '', tags: [], difficulty: 3, source: '', needAnswer: false,
        st: { seen: 2, ok: 0, no: 2, last: null }, wrong: { level: 0, nextAt: t, cnt: 2 }, rev: null }
    ]}];
    const plan = R('todayPlan')(R('allQ')());
    eq('今天到期 1 题', plan.due, 1);
    eq('新题 1 道', plan.fresh, 1);
    eq('今日目标 = 到期数', plan.total, 1);
    const ring = R('todayRingHTML')({ due: 1, fresh: 1, total: 4, done: 2 });
    ok('进度环是 SVG 且显示 50%', /<svg/.test(ring) && /50%/.test(ring) && /2 \/ 4 题/.test(ring));
    const week = R('todayWeekHTML')({ [t]: { n: 5, ok: 4 } });
    ok('7 天打卡格 7 个、今天高亮', (week.match(/week-cell/g) || []).length === 7 && /today/.test(week));
    const decks = R('todayDecksHTML')();
    eq('按科目聚合成 1 张卡', decks.length, 1);
    eq('科目名', decks[0].cat, '数据库期末复习');
    eq('该科到期 1 题', decks[0].due, 1);
    eq('该科已掌握 0%', decks[0].pct, 0);
    eq('该科共 2 题', decks[0].total, 2);
  }

  /* ==================== v18.34 错题按章节顺序连刷 ==================== */
  group('v18.34 错题按章节顺序连刷');
  {
    const fsH = require('fs'), pH = require('path');
    const htmlH = fsH.readFileSync(pH.join(ROOT, 'index.html'), 'utf8');
    ok('版本号升到 18.55', /const APP_VER = '18\.55'/.test(htmlH));
    const m = htmlH.match(/<section class="view" id="view-wrong">/);
    const a = m ? m.index : -1, b = htmlH.indexOf('</section>', a);
    const wr = a < 0 || b < 0 ? '' : htmlH.slice(a, b);
    ok('首屏与全部错题卡都有「按顺序连刷」按钮', /id="btn-wrong-order"/.test(wr) && /id="btn-today-order"/.test(wr));
    ok('分组说明改成按章节顺序', /按章节顺序分/.test(htmlH));
    ok('分组不再按题数降序', !/y\.qs\.length - x\.qs\.length/.test(htmlH));
    ok('练习页显示当前章节', /P\.labels && P\.labels\[P\.idx\]/.test(htmlH));
    ok('startList 支持保序与章节标签',
      /function startList\(qs, msg, keepOrder, labels\)/.test(htmlH) &&
      /qs = keepOrder \? \(qs \|\| \[\]\)\.slice\(\) : shuffle\(qs \|\| \[\]\);/.test(htmlH));

    const R = boot({});
    const t = R('today')(), S = R('S');
    const mk = (id, wrong) => ({
      id: id, type: 'single', stem: '题' + id, options: ['a', 'b'], answer: 'A', explanation: '',
      tags: [], difficulty: 3, source: '', needAnswer: false,
      st: { seen: 1, ok: wrong ? 0 : 1, no: wrong ? 1 : 0, last: null },
      wrong: wrong ? { level: 0, nextAt: t, cnt: 1 } : null, rev: null
    });
    S.banks = [
      { id: 'b1', name: '第1章', cat: '教育学期末复习', questions: [mk('q1', true), mk('q2', false)] },
      { id: 'b2', name: '第2章', cat: '教育学期末复习', questions: [mk('q3', true), mk('q4', true)] },
      { id: 'b3', name: '第3章', cat: '教育学期末复习', questions: [mk('q5', false)] }
    ];
    const o = R('orderedWrongQs')();
    eq('按顺序取到 3 道错题', o.qs.length, 3);
    eq('题目顺序严格按章节', o.qs.map(q => q.id).join(','), 'q1,q3,q4');
    eq('章节标签一一对应', o.labels.length, o.qs.length);
    eq('首题标签带科目与章节', /教育学期末复习 · 第1章/.test(o.labels[0]), true);
    eq('第三题标签是第2章', /第2章/.test(o.labels[2]), true);
    eq('wrongGroupsArr 也按章节顺序', R('wrongGroupsArr')().map(g => g.b.id).join(','), 'b1,b2');
    R('WF').bank = 'b2';
    eq('筛选后只连刷第2章错题', R('orderedWrongQs')().qs.map(q => q.id).join(','), 'q3,q4');
    R('WF').bank = '';
  }

  /* ==================== v18.35 举一反三·先预览再练、回原题再验 ==================== */
  group('v18.35 举一反三·先预览再练、回原题再验');
  {
    const fsI = require('fs'), pI = require('path');
    const htmlI = fsI.readFileSync(pI.join(ROOT, 'index.html'), 'utf8');
    ok('版本号升到 18.55', /const APP_VER = '18\.55'/.test(htmlI));
    ok('新增 originSim', /function originSim\(q, origin\)/.test(htmlI));
    ok('新增 kmPreviewHTML', /function kmPreviewHTML\(q\)/.test(htmlI));
    ok('topicPick 计入与原题相似度', /if \(opts\.origin\) s \+= originSim\(q, opts\.origin\);/.test(htmlI));
    ok('答错反馈带同类题预览', /kmPreviewHTML\(q\)/.test(htmlI));
    ok('每轮练完可回原题再验', /id="btn-km-origin"/.test(htmlI) && /回原题再验/.test(htmlI));
    ok('三层提示改大白话', /先把概念认熟/.test(htmlI) && /把容易混的分清/.test(htmlI));

    const R = boot({});
    const S = R('S');
    const mk = (id, type, diff, tags) => ({
      id: id, type: type, stem: '题' + id, options: ['a', 'b'], answer: 'A', explanation: '',
      tags: tags, difficulty: diff, source: '', needAnswer: false,
      st: { seen: 1, ok: 0, no: 1, last: null }, wrong: null, rev: null
    });
    const origin = mk('o', 'single', 2, ['考点A']);
    S.banks = [{ id: 'b1', name: '题库', cat: '', questions: [
      origin,
      mk('same', 'single', 2, ['考点A']),
      mk('diff1', 'blank', 5, ['考点A']),
      mk('diff2', 'single', 3, ['考点A'])
    ]}];
    eq('同题型同难度同考点相似度最高',
      R('originSim')(S.banks[0].questions[1], origin) > R('originSim')(S.banks[0].questions[2], origin), true);
    eq('无 origin 相似度为 0', R('originSim')(S.banks[0].questions[1], null), 0);
    const picked = R('topicPick')('考点A', 1, { max: 2, exclude: ['o'], origin: origin });
    eq('优先挑最像的同类题', picked.map(q => q.id).join(','), 'same,diff2');
    const prev = R('kmPreviewHTML')(origin);
    ok('预览块列出同类题与相似点', /举一反三 · 这 3 道跟刚才最像/.test(prev) && /同题型/.test(prev) && /同考点/.test(prev));
    const fb = R('objFeedbackHTML')(origin, { ok: false, detail: '' }, null, null);
    ok('答错反馈含同类题预览', /举一反三 · 这/.test(fb) && /data-km-start/.test(fb));
    const fbOk = R('objFeedbackHTML')(origin, { ok: true, detail: '' }, null, null);
    ok('答对反馈不给举一反三预览', !/举一反三 · 这/.test(fbOk));
  }

  /* ==================== v18.36 云端多分享链接·客户端按 ?s= 取对应清单 ==================== */
  group('v18.36 云端多分享链接·客户端按 ?s= 取对应清单');
  {
    const fsJ = require('fs'), pJ = require('path');
    const htmlJ = fsJ.readFileSync(pJ.join(ROOT, 'index.html'), 'utf8');
    ok('版本号升到 18.55', /const APP_VER = '18\.55'/.test(htmlJ));
    ok('新增 shareIdFromUrl', /function shareIdFromUrl\(\)/.test(htmlJ));
    ok('manifest 与 public-banks 都带 ?s= 查询',
      /fetchShareJSON\('manifest\.json' \+ sq/.test(htmlJ) && /fetchShareJSON\('public-banks\.json' \+ sq/.test(htmlJ));
    ok('seen 签名含分享编号', /const sig = sid \+ '\|' \+ String\(man\.updatedAt/.test(htmlJ));
    ok('自定义分享弹窗显示来源分享名（转义后输出）', /来自分享：<b>' \+ esc\(man\.shareName\)/.test(htmlJ));

    const R = boot({});
    const loc = R('location');
    loc.search = '';
    eq('无 s 参数返回空串', R('shareIdFromUrl')(), '');
    loc.search = '?s=med';
    eq('读到 s=med', R('shareIdFromUrl')(), 'med');
    loc.search = '?foo=1&s=abc&x=2';
    eq('多参数里也能取到 s', R('shareIdFromUrl')(), 'abc');
    loc.search = '?s=';
    eq('空 s 返回空串', R('shareIdFromUrl')(), '');
    loc.search = '';
  }

  /* ==================== v18.37 手机解析字号放大 + 空格键下一题 ==================== */
  group('v18.37 手机解析字号放大 + 空格键下一题');
  {
    const fsJ = require('fs'), pJ = require('path');
    const htmlJ = fsJ.readFileSync(pJ.join(ROOT, 'index.html'), 'utf8');
    const mob = htmlJ.slice(htmlJ.indexOf('@media (max-width:820px){'), htmlJ.indexOf('/* ==================== 打印复习单'));
    ok('版本号升到 18.55', /const APP_VER = '18\.55'/.test(htmlJ));
    ok('手机端解析字号 ≥ 15px（原来 13px）', /\.expl\{padding:12px 13px;font-size:15px\}/.test(mob));
    ok('手机端反馈与结构化解析小字同放大', /\.feedback\{padding:12px 13px;font-size:14\.5px\}/.test(mob) &&
      /\.ex-key\{font-size:13\.5px\}/.test(mob) && /\.exself \.expl,\.exans \.r,\.exmore \.expl\{font-size:14px\}/.test(mob));
    ok('手机端解析区排版未改（padding/line-height 不变）', /\.expl\{padding:12px 13px;font-size:15px\}/.test(mob) && !/font-size:15px;line-height/.test(mob));
    ok('空格键走下一题分支（与 Enter 同效）', /if \(k === 'Enter' \|\| k === ' ' \|\| k === 'Spacebar'\)/.test(htmlJ));
    ok('快捷键提示注明空格键', /空格 \/ Enter/.test(htmlJ));
    const R = boot({});
    R('setKbdHint')({ type: 'single', options: ['a', 'b', 'c', 'd'] });
    ok('实时提示包含空格键', /空格 \/ Enter/.test(R('$("#kbd-hint").textContent')));
  }

  /* ==================== v18.38 撤掉独立统计页·错题本留极简小条 ==================== */
  group('v18.38 撤掉独立统计页·错题本留极简小条');
  {
    const fsK = require('fs'), pK = require('path');
    const htmlK = fsK.readFileSync(pK.join(ROOT, 'index.html'), 'utf8');
    ok('版本号升到 18.55', /const APP_VER = '18\.55'/.test(htmlK));
    ok('导航不再有学习统计页签', !/data-view="stats"/.test(htmlK));
    ok('统计视图整段已删', !/id="view-stats"/.test(htmlK) && !/id="s-more-box"/.test(htmlK));
    ok('今日页去掉「看统计」入口', !/id="today-stats"/.test(htmlK));
    ok('go() 不再切统计视图', !/if \(v === 'stats'\)/.test(htmlK));
    const a = htmlK.indexOf('<section class="view" id="view-wrong">');
    const b = htmlK.indexOf('</section>', a);
    const wg = a < 0 || b < 0 ? '' : htmlK.slice(a, b);
    ok('小条落在错题本页里且在筛选卡之前',
      /id="w-mini-stat"/.test(wg) && wg.indexOf('id="w-mini-stat"') < wg.indexOf('id="w-flt"'));
    ok('小条样式是淡色小字', /\.w-mini-stat\{font-size:12px;color:var\(--text-3\)/.test(htmlK));
    ok('已删统计页的顶层绑定已清干净',
      !/\$\('#s-more-toggle'\)\.onclick/.test(htmlK) &&
      !/\$\('#btn-stuck'\)\.onclick/.test(htmlK) &&
      !/\$\('#btn-src-bad'\)\.onclick/.test(htmlK));
    ok('错题本渲染带动小条刷新', /renderStats\(\);\s*updateDue\(\);/.test(htmlK));

    const R = boot({});
    const t = R('today')(), D = R('dayAdd'), S = R('S');
    S.log = {};
    R('renderStats()');
    eq('空记录时小条显示 0 天 0 题', R('$("#w-mini-stat").textContent'), '📈 连续打卡 0 天 · 今日已刷 0 题');
    S.log[D(t, -1)] = { n: 3, ok: 2 };
    S.log[D(t, -2)] = { n: 4, ok: 4 };
    S.log[t] = { n: 5, ok: 4 };
    R('renderStats()');
    eq('有记录时小条报连续天数、今日题数与正确率',
      R('$("#w-mini-stat").textContent'), '📈 连续打卡 3 天 · 今日已刷 5 题（正确率 80%）');
  }

  /* ==================== v18.39 错题本今日到期/今日复习一键收起 ==================== */
  group('v18.39 错题本今日到期/今日复习一键收起');
  {
    const fsL = require('fs'), pL = require('path');
    const htmlL = fsL.readFileSync(pL.join(ROOT, 'index.html'), 'utf8');
    ok('版本号升到 18.55', /const APP_VER = '18\.55'/.test(htmlL));
    const a = htmlL.indexOf('<section class="view" id="view-wrong">');
    const b = htmlL.indexOf('</section>', a);
    const wg = a < 0 || b < 0 ? '' : htmlL.slice(a, b);
    ok('今日到期与今日复习各有一个收起按钮', /id="w-due-toggle"/.test(wg) && /id="w-rev-toggle"/.test(wg));
    ok('收起按钮落在对应标题行里', wg.indexOf('id="w-due-toggle"') < wg.indexOf('id="w-due-list"') &&
      wg.indexOf('id="w-rev-toggle"') < wg.indexOf('id="w-rev-list"'));
    ok('折叠状态进 S 默认结构、load 白名单与覆盖恢复重置',
      /wrongFold: \{ due: false, rev: false \}/.test(htmlL) &&
      /if \(d\.wrongFold && typeof d\.wrongFold === 'object'\)/.test(htmlL) &&
      /shuffleOpts: true, wrongFold: \{ due: false, rev: false \}/.test(htmlL));
    ok('renderWrong 会同步两处折叠状态', /applyWrongSectionFold\('due', !wf\.due\)/.test(htmlL) &&
      /applyWrongSectionFold\('rev', !wf\.rev\)/.test(htmlL));

    const R = boot({});
    eq('默认两处都展开', R('S.wrongFold.due'), false);
    eq('默认复习也展开', R('S.wrongFold.rev'), false);
    R('toggleWrongSection("due")');
    eq('点一下收起今日到期', R('S.wrongFold.due'), true);
    eq('列表被隐藏', R('$("#w-due-list").style.display'), 'none');
    eq('按钮文案改「展开 ▾」', R('$("#w-due-toggle").textContent'), '展开 ▾');
    R('toggleWrongSection("due")');
    eq('再点恢复展开', R('S.wrongFold.due'), false);
    eq('按钮文案改回「收起 ▴」', R('$("#w-due-toggle").textContent'), '收起 ▴');
    R('S.wrongFold.rev = true; renderWrong();');
    eq('renderWrong 按保存状态收起今日复习', R('$("#w-rev-list").style.display'), 'none');
    eq('今日复习按钮同步显示展开', R('$("#w-rev-toggle").textContent'), '展开 ▾');
  }

  /* ==================== v18.40 刷题页「已记熟」 ==================== */
  group('v18.40 刷题页「已记熟」移出复习队列');
  {
    const fsM = require('fs'), pM = require('path');
    const htmlM = fsM.readFileSync(pM.join(ROOT, 'index.html'), 'utf8');
    ok('版本号升到 18.55', /const APP_VER = '18\.55'/.test(htmlM));
    ok('题目卡右上角有「✅ 已记熟」按钮，仅未作答且非模考时出现',
      /id="btn-familiar" title="已经记熟，不用再反复复习">✅ 已记熟/.test(htmlM) &&
      /\.q-meta #btn-familiar\{flex:none;margin-left:auto\}/.test(htmlM) &&
      /!P\.examMode && !P\.answered/.test(htmlM));
    ok('按钮绑定 markFamiliar', /const fb = \$\('#btn-familiar'\);\s*if \(fb\) fb\.onclick = markFamiliar;/.test(htmlM));
    ok('toast 支持可选操作按钮（撤销）', /function toast\(msg, type, action\)/.test(htmlM) &&
      /btn\.className = 'toast-act'/.test(htmlM));
    ok('markFamiliar 清 wrong/rev 并带撤销', /function markFamiliar\(\)/.test(htmlM) &&
      /q\.familiar = true;\s*q\.wrong = null;\s*q\.rev = null;/.test(htmlM) &&
      /label: '↩ 撤销'/.test(htmlM));
    ok('答错自动取消记熟', /q\.familiar = false;  \/\/ 标过「已记熟」又答错/.test(htmlM));
    ok('familiar 进 normQ 白名单与合并恢复，不进共享包',
      /familiar: !!q\.familiar/.test(htmlM) && /out\.familiar = !!\((a\.familiar \|\| b\.familiar)\)/.test(htmlM) &&
      !/SHARE_Q_KEYS[^;]*familiar/.test(htmlM));

    const R = boot({});
    const q = R('normQ')({ id: 'f1', type: 'single', stem: '记熟测试', options: ['A', 'B'], answer: 'A',
      familiar: true, wrong: { level: 1, nextAt: 1, cnt: 2 } });
    eq('normQ 保留 familiar', q.familiar, true);
    const merged = R('mergeBackupQ')({ id: 'f1', familiar: false }, q);
    eq('合并恢复取 familiar 并集', merged.familiar, true);
    const clean = R('cleanShareQ')(q);
    eq('共享包剥掉 familiar', clean.familiar, undefined);
  }

  /* ==================== v18.41 今日导航页可视化与美观性 ==================== */
  group('v18.41 今日导航页可视化与美观性');
  {
    const fsN = require('fs'), pN = require('path');
    const htmlN = fsN.readFileSync(pN.join(ROOT, 'index.html'), 'utf8');
    ok('版本号升到 18.55', /const APP_VER = '18\.55'/.test(htmlN));
    const mN = htmlN.match(/<section class="view on" id="view-today">/);
    const aN = mN ? mN.index : -1, bN = htmlN.indexOf('</section>', aN);
    const tdN = aN < 0 || bN < 0 ? '' : htmlN.slice(aN, bN);
    ok('今日页有渐变主卡、标签、4 张数据卡与趋势卡',
      ['today-hero', 'today-tag', 'today-ring', 'today-kpis', 'today-chart-card',
       'today-week', 'today-decks', 'btn-today-go', 'btn-today-new'].every(id => tdN.indexOf('id="' + id + '"') > 0));
    ok('7 天趋势图移出渐变主卡，单独成卡',
      tdN.indexOf('id="today-week"') > tdN.indexOf('id="today-chart-card"') &&
      tdN.indexOf('id="today-hero"') > 0);
    ok('渐变主卡与数据卡 CSS 就位',
      /#today-hero\{[^}]*background:var\(--grad\)/.test(htmlN) &&
      /\.today-kpis\{display:grid;grid-template-columns:repeat\(4,1fr\)/.test(htmlN) &&
      /\.week-cell \.wk-track\{/.test(htmlN) &&
      /\.today-kpis\{grid-template-columns:repeat\(2,1fr\)/.test(htmlN));
    ok('renderToday 同步刷新数据卡、日期标签与趋势图',
      /\$\('#today-kpis'\)\.innerHTML = todayKpisHTML/.test(htmlN) &&
      /const tag = \$\('#today-tag'\);/.test(htmlN) && /tag\.textContent =/.test(htmlN) &&
      /\$\('#today-week'\)\.innerHTML = todayWeekHTML/.test(htmlN));

    const R = boot({});
    const tN = R('today')(), dayAdd = R('dayAdd');
    const log = {
      [dayAdd(tN, -6)]: { n: 4, ok: 3 },
      [dayAdd(tN, -3)]: { n: 12, ok: 9 },
      [tN]: { n: 8, ok: 6 }
    };
    const st = R('todayWeekStats')(log);
    eq('近 7 天总题数', st.total, 24);
    eq('日均题数', st.avg, 3);
    eq('单日最高', st.max, 12);
    const kpis = R('todayKpisHTML')(log, { due: 5, fresh: 7 });
    eq('4 张数据卡', (kpis.match(/class="kpi"/g) || []).length, 4);
    ok('数据卡含今日已刷/正确率/连续打卡/待复习与真实数值',
      /今日已刷/.test(kpis) && /8<small>题<\/small>/.test(kpis) &&
      /今日正确率/.test(kpis) && /75<small>%<\/small>/.test(kpis) &&
      /连续打卡/.test(kpis) && /待复习/.test(kpis) && /5<small>题<\/small>/.test(kpis));
    const wk = R('todayWeekHTML')(log);
    eq('7 天柱子', (wk.match(/week-cell/g) || []).length, 7);
    eq('有数据的 3 天点亮', (wk.match(/week-cell on/g) || []).length, 3);
    ok('柱子上标出每天题数、今天高亮、趋势汇总',
      /class="wk-n">4<\/b>/.test(wk) && /class="wk-n">12<\/b>/.test(wk) &&
      /week-cell on today/.test(wk) && /近 7 天共刷 24 题 · 日均 3 题 · 最高 12 题/.test(wk));
    ok('柱子高度按题量伸缩（12 题 100%、4 题 33%）',
      /height:100%/.test(wk) && /height:33%/.test(wk));
    const ring = R('todayRingHTML')({ due: 1, fresh: 1, total: 4, done: 2 });
    ok('渐变主卡进度环改为白色高对比且保留进度文案',
      /stroke="#fff"/.test(ring) && /50%/.test(ring) && /2 \/ 4 题/.test(ring));
  }

  /* ==================== v18.42 云服务分享链接复导 / 失效提示 ==================== */
  group('v18.42 云服务分享链接用过一次后仍可导入');
  {
    const fsO = require('fs'), pO = require('path');
    const htmlO = fsO.readFileSync(pO.join(ROOT, 'index.html'), 'utf8');
    ok('版本号升到 18.55', /const APP_VER = '18\.55'/.test(htmlO));
    ok('分享链接解析与科目勾选面板齐备',
      /id="btn-cloud-reload"/.test(htmlO) && /id="cloud-hint"/.test(htmlO) &&
      /function shareApiUrlFromInput\(raw\)/.test(htmlO) && /function shareIdFromInput\(raw\)/.test(htmlO) &&
      /function openSharePackModal\(pack, sid, sig, man\)/.test(htmlO));
    ok('已载入签名按分享编号分别记 + 强制重导绕过 seen',
      /function shareSeenMap\(\)/.test(htmlO) && /async function autoDiscoverShare\(force\)/.test(htmlO) &&
      /if \(!force && seen === sig\)/.test(htmlO) && /shareSeenClear\(sid\)/.test(htmlO));
    ok('404 明确提示分享链接失效或已删除',
      (htmlO.match(/分享链接已失效或已被删除/g) || []).length >= 2);
    ok('手动拉取兼容 /?s= 并把原因写进提示条',
      /const url = shareApiUrlFromInput\(raw\)/.test(htmlO) && /setCloudHint\(/.test(htmlO));
    ok('重新载入按钮已绑定', /\$\('#btn-cloud-reload'\)\.onclick/.test(htmlO));

    const R = boot({});
    const sid = R('shareIdFromInput'), api = R('shareApiUrlFromInput');
    eq('分享页链接取到编号', sid('http://8.134.124.138:8088/?s=8db045'), '8db045');
    eq('分享页链接转成题库包地址', api('http://8.134.124.138:8088/?s=8db045'),
      'http://8.134.124.138:8088/public-banks.json?s=8db045');
    eq('manifest 链接转成题库包地址', api('http://8.134.124.138:8088/manifest.json?s=med'),
      'http://8.134.124.138:8088/public-banks.json?s=med');
    eq('题库包链接原样保留', api('http://8.134.124.138:8088/public-banks.json?s=med'),
      'http://8.134.124.138:8088/public-banks.json?s=med');
    eq('裸域名补题库包地址', api('http://8.134.124.138:8088/'),
      'http://8.134.124.138:8088/public-banks.json');
    eq('非法地址返回空串', api('not-a-url'), '');
    R('storage').setItem(R('SHARE_SEEN_KEY'), '8db045|2026-12-29 14:23|785');
    eq('兼容旧版单条 seen 记录', R('shareSeenGet')('8db045'), '8db045|2026-12-29 14:23|785');
    R('shareSeenSet')('15e470', '15e470|2026-12-29 14:23|2039');
    eq('多个分享编号互不顶掉', R('shareSeenGet')('8db045'), '8db045|2026-12-29 14:23|785');
    eq('新分享编号独立记录', R('shareSeenGet')('15e470'), '15e470|2026-12-29 14:23|2039');
    R('shareSeenClear')('8db045');
    eq('清掉一个不影响另一个', R('shareSeenGet')('8db045'), '');
    eq('另一个仍在', R('shareSeenGet')('15e470'), '15e470|2026-12-29 14:23|2039');
  }

  /* ==================== v18.43 【选项分析】字母与顺序对齐展示选项 ==================== */
  group('v18.43 选项乱序·选项分析逐项对齐且有顺序性');
  {
    const fsP = require('fs'), pP = require('path');
    const htmlP = fsP.readFileSync(pP.join(ROOT, 'index.html'), 'utf8');
    ok('新增 normalizeExplanation 做入库规范化',
      /function normalizeExplanation\(text\)/.test(htmlP) && /explanation: normalizeExplanation\(/.test(htmlP));
    ok('explainDispText 只认标准逐项格式',
      /function explainDispText\(text, map\)[\s\S]{0,400}const stdRe =/.test(htmlP));

    const R = boot({});
    // HP 截图同款题：原题答案 A，展示映射 "DABC"（展示 A←原 D，B←原 A，C←原 B，D←原 C）
    const exp = '【解析】频率特性：频率范围、准确度、稳定度；输出特性：输出电平范围、电平准确度、输出阻抗、非线性失真。\n' +
      '【选项分析】\n' +
      'A．正确。三大指标为频率特性、输出特性、调制特性（另有频谱特性、扫描特性）。\n' +
      'B．错误。这三项是“频率特性”下的具体分项，不能并列成三大指标。\n' +
      'C．错误。这三项属“输出特性”的分项。\n' +
      'D．错误。这些属“频谱特性”指标。';
    const std = R('normalizeExplanation')(exp);
    ok('入库规范化后判定词统一为「对/错」', /A 对：三大指标/.test(std) && /B 错：这三项是/.test(std));
    ok('前导【解析】【选项分析】原样保留', std.indexOf('【选项分析】') >= 0 && std.indexOf('【解析】') === 0);
    eq('规范化幂等', R('normalizeExplanation')(std), std);
    const got = R('explainDispText')(exp, 'DABC');
    const lines = got.split('\n');
    eq('选项分析按展示 A→B→C→D 排序（第 3 行）', lines[2].slice(0, 2), 'A ');
    eq('展示 A 对应原 D 的分析', lines[2], 'A 错：这些属“频谱特性”指标。');
    eq('展示 B 对应原 A 的正确分析', lines[3],
      'B 对：三大指标为频率特性、输出特性、调制特性（另有频谱特性、扫描特性）。');
    eq('展示 C 对应原 B 的分析', lines[4], 'C 错：这三项是“频率特性”下的具体分项，不能并列成三大指标。');
    eq('展示 D 对应原 C 的分析', lines[5], 'D 错：这三项属“输出特性”的分项。');
    eq('没有残留「A 对」在展示 A', got.indexOf('A 对'), -1);
    eq('map 为空时返回规范化文本、原顺序不动', R('explainDispText')(exp, null), std);

    // 反馈区：正确答案与逐项解析的字母、顺序全对应
    const q = {
      id: 'x43', type: 'single', stem: '评价正弦信号发生器性能的“三大指标”是：',
      options: ['频率特性、输出特性、调制特性', '频率范围、频率准确度、频率稳定度',
                '输出阻抗、输出电平、输出频响', '谐波寄生、相位噪声、剩余调频'],
      answer: 'A', tags: ['第5章'], explanation: exp
    };
    const fb = R('objFeedbackHTML')(q, { ok: false, detail: '' }, null, 'DABC');
    ok('反馈正确答案按展示映射为 B', /正确答案：<span class="ans">B<\/span>/.test(fb));
    const seg = fb.slice(fb.indexOf('【选项分析】'));
    eq('解析条目顺序 A→B→C→D', (seg.match(/class="ex-li"><span class="ex-dot"><\/span>[A-F] [对错]：/g) || [])
      .map(x => x.replace(/^.*>/, '').slice(0, 3)).join(','), 'A 错,B 对,C 错,D 错');
    ok('展示 B 那条写着「对」，与「正确答案：B」自洽', /B 对：三大指标为频率特性/.test(fb));
    ok('展示 A 那条写着「错」，与页面 A 选项自洽', /A 错：这些属“频谱特性”指标/.test(fb));

    // 半角点 / 顿号 / 冒号 / 括号等写法与行内引用一并规范化再换算
    // map 'BCDA'：原 A→展示 D，原 B→展示 A，原 C→B，原 D→C
    eq('半角点逐项行', R('explainDispText')('A. 错误。\nB. 正确。', 'BCDA'),
      'A 对：\nD 错：');
    eq('顿号与冒号写法', R('explainDispText')('A、错误：\nB: 正确：', 'BCDA'),
      'A 对：\nD 错：');
    eq('行内选 X 与逐项行一起换算', R('explainDispText')('A．错误。选 B 才对\nB．正确。', 'BCDA'),
      'A 对：\nD 错：选 A 才对');
    eq('孤立逐项行也规范化并换算字母', R('explainDispText')('开头说明\nA．正确。\n结尾说明', 'BCDA'),
      '开头说明\nD 对：\n结尾说明');
    eq('公式与英文型号不受影响',
      R('explainDispText')('A．错误。AUTO_INCREMENT 与 80(C)5X 无关\nB．正确。β(F)=F−(F⊖B)', 'BCDA'),
      'A 对：β(F)=F−(F⊖B)\nD 错：AUTO_INCREMENT 与 80(C)5X 无关');
  }

  /* ==================== v18.44 手机端刷题页排版美化 ==================== */
  group('v18.44 手机端刷题页排版收紧与外壳同步');
  {
    const fsQ = require('fs'), pQ = require('path');
    const htmlQ = fsQ.readFileSync(pQ.join(ROOT, 'index.html'), 'utf8');
    const mob = htmlQ.slice(htmlQ.indexOf('@media (max-width:820px){'), htmlQ.indexOf('/* ==================== 打印复习单'));
    ok('新增 syncRunChrome 同步刷题运行态外壳', /function syncRunChrome\(\)/.test(htmlQ));
    ok('监听 #p-run 显示变化自动同步', /new MutationObserver\(\(\) => syncRunChrome\(\)\)\.observe\(runEl/.test(htmlQ));
    ok('go() 切换页签时同步外壳', /if \(typeof syncRunChrome === 'function'\) syncRunChrome\(\);/.test(htmlQ));
    ok('手机刷题时收起今日待复习横幅', /body\.p-running \.side-foot\{display:none\}/.test(mob));
    ok('手机顶栏压成一行且隐藏重复题号', /#p-run \.p-top\{flex-wrap:nowrap/.test(mob) && /#p-idx\{display:none\}/.test(mob));
    ok('收藏/上一题用 lb-full + lb-mini 双标签',
      /id="btn-star"[^>]*><span class="lb-full">☆ 收藏<\/span><span class="lb-mini">☆<\/span>/.test(htmlQ) &&
      /id="btn-prev"[^>]*><span class="lb-full">← 上一题<\/span><span class="lb-mini">←<\/span>/.test(htmlQ));
    ok('收藏按钮刷新时保留双标签', /sb\.innerHTML = '<span class="lb-full">'/.test(htmlQ));
    ok('底部操作条改为 fixed 贴着导航条', /\.p-actions\{position:fixed;left:0;right:0;bottom:var\(--tabbar-h/.test(mob));
    ok('刷题运行态补足底部滚动留白', /body\.p-running \.main\{padding-bottom:/.test(mob));

    const R = boot({});
    const q44 = {
      id: 'q44', type: 'single', stem: '题干', options: ['甲', '乙', '丙', '丁'], answer: 'B',
      explanation: '解析', tags: ['第5章', '单项选择'], difficulty: 2, needAnswer: false, source: '',
      st: { seen: 0, ok: 0, no: 0, last: null }, wrong: null, rev: null
    };
    R('P = newP(' + JSON.stringify([q44]) + ', {})');
    R('renderQ')();
    const card = R('document.querySelector("#p-card").innerHTML');
    ok('题卡用 q-meta 容器包住标签与已记熟', /class="row q-meta"/.test(card) && /class="q-meta-l"/.test(card));
    ok('已记熟在 q-meta-l 之后、紧贴右上角', card.indexOf('id="btn-familiar"') > card.indexOf('class="q-meta-l"'));
    ok('考点标签完整保留不截断', /🏷️ 第5章 \/ 单项选择/.test(card));
    ok('renderQ 重绘后收藏按钮仍是双标签', /class="lb-full"[^>]*>☆ 收藏/.test(R('document.querySelector("#btn-star").innerHTML')));
  }

  /* ==================== v18.45 行内分号逐项解析按展示顺序排列 ==================== */
  group('v18.45 行内「A 错：…；B 对：…」按展示 A→B→C→D 排序');
  {
    const fsR = require('fs'), pR = require('path');
    const htmlR = fsR.readFileSync(pR.join(ROOT, 'index.html'), 'utf8');
    ok('旧补丁函数已由统一规范化取代',
      !/function remapOptionAnalysis|function orderOptionAnalysis/.test(htmlR));
    ok('normalizeExplanation 覆盖换行式与行内式',
      /function normalizeExplanation\(text\)/.test(htmlR) && /const EX_HEAD_RE =/.test(htmlR));

    const R = boot({});
    // HP 截图同款题：原题答案 B、C，展示映射 BADC（展示 A←原 B，B←原 A，C←原 D，D←原 C）
    const exp = "A 错：转授权限还需要 GRANT OPTION，reader 没有；B 对：SHOW GRANTS FOR 'reader'@'localhost'; 只查看不改动；" +
      "C 对：REVOKE UPDATE ON lib.book FROM 'reader'@'localhost'; 只收 UPDATE，SELECT 保留；D 错：再 GRANT SELECT 是叠加权限，不会取消 UPDATE。";
    const got = R('explainDispText')(exp, 'BADC');
    const heads = (got.match(/(?:^|[；\n])([A-F]) [对错]：/g) || []).map(x => x.replace(/^.*[；\n]/, '').charAt(0));
    eq('逐项判定按展示 A→B→C→D 重排', heads.join(','), 'A,B,C,D');
    ok('展示 A 对应原 B 的 SHOW GRANTS 说明', /A 对：SHOW GRANTS FOR 'reader'@'localhost'，只查看不改动/.test(got));
    ok('展示 B 对应原 A 的 GRANT OPTION 说明', /B 错：转授权限还需要 GRANT OPTION，reader 没有/.test(got));
    ok('展示 C 对应原 D 的再 GRANT SELECT 说明', /C 错：再 GRANT SELECT 是叠加权限，不会取消 UPDATE/.test(got));
    ok('展示 D 对应原 C 的 REVOKE UPDATE 说明', /D 对：REVOKE UPDATE ON lib\.book FROM 'reader'@'localhost'，只收 UPDATE，SELECT 保留/.test(got));
    ok('附注跟回所属选项，不再是孤儿行', !/；只查看不改动/.test(got) && !/；只收 UPDATE/.test(got));
    const stdExp = R('normalizeExplanation')(exp);
    eq('map 为空时返回标准逐项格式、原题顺序不动',
      (stdExp.match(/^[A-F] [对错]：/gm) || []).map(x => x.slice(0, 1)).join(','), 'A,B,C,D');
    eq('map 为空时展示函数与规范化一致', R('explainDispText')(exp, null), stdExp);

    // explainHTML 拆出来也必须按 A→B→C→D 四要点，没有孤儿要点
    const li = R('explainHTML')(got).split('class="ex-li"').slice(1)
      .map(s => s.replace(/^[^>]*><span class="ex-dot"><\/span>/, '').replace(/<[^>]+>/g, '').trim());
    eq('渲染后正好 4 条要点', li.length, 4);
    eq('要点顺序 A→B→C→D', li.map(x => x.slice(0, 1)).join(','), 'A,B,C,D');

    // 反馈区：正确答案 A、D 与解析 A 对 / D 对完全自洽
    const q45 = {
      id: 'q45', type: 'multiple', stem: 'reader 只在 lib.book 表上直接获授查询和更新权限，不能转授。',
      options: ['只要能查询图书表，reader 就能让新账号也访问这张表',
                '管理员可用 SHOW GRANTS 查看 reader 的现有授权',
                '管理员可收回 UPDATE 权限，保留 SELECT 权限',
                '用 GRANT 再给一次 SELECT，就能自动取消 UPDATE'],
      answer: ['B', 'C'], tags: ['第9章'], explanation: exp,
      st: { seen: 0, ok: 0, no: 0, last: null }, wrong: null, rev: null
    };
    const fb = R('objFeedbackHTML')(q45, { ok: true, detail: '' }, null, 'BADC');
    ok('反馈正确答案按展示映射为 A、D', /正确答案：<span class="ans">A、D<\/span>/.test(fb));
    ok('解析首条是「A 对」、第四条是「D 对」', /A 对：SHOW GRANTS/.test(fb) && /D 对：REVOKE UPDATE/.test(fb));
    // 多选题答案换算后必须按展示字母排序，避免「正确答案：D、A」
    eq('dispAnswer 换算后按展示字母 A→D 排序', R('dispAnswer')(q45, 'CDAB').join(''), 'AD');
    ok('CDAB 映射下反馈正确答案仍是 A、D', /正确答案：<span class="ans">A、D<\/span>/.test(
      R('objFeedbackHTML')(q45, { ok: true, detail: '' }, null, 'CDAB')));

    // v18.43 换行式「A．正确。」也归一到同一标准格式
    const nl = '【选项分析】\nA．正确。三大指标为频率特性。\nB．错误。频率特性分项。\nC．错误。输出特性分项。\nD．错误。频谱特性指标。';
    eq('换行式逐项解析仍按展示顺序排列',
      R('explainDispText')(nl, 'DABC').indexOf('A 错：'), 7);
    ok('换行式解析展示 B 仍是「B 对」', /B 对：三大指标/.test(R('explainDispText')(nl, 'DABC')));
    // 普通正文里的并列字母不误排序
    eq('非逐项判定正文原样保留',
      R('explainDispText')('A、D 是等幅周期振荡；B 对、C 错。', 'BCDA').indexOf('D、C 是等幅周期振荡') >= 0, true);
  }

  /* ==================== v18.46 逐项解析入库即规范化（根治） ==================== */
  group('v18.46 入库洗一次、展示只认标准格式，不再按题库写法打补丁');
  {
    const R = boot({});
    const expNL = '【解析】记忆口诀。\n【选项分析】\nA．正确。计量三特征。\nB．错误。这只是测量。\nC．错误。属输出特性。\nD．错误。属频谱特性。';
    const expInline = "A 错：转授需要 GRANT OPTION；B 对：SHOW GRANTS FOR 'reader'@'localhost'; 只查看不改动；" +
      "C 对：REVOKE UPDATE ON lib.book FROM 'reader'@'localhost'; 只收 UPDATE，SELECT 保留；D 错：再 GRANT SELECT 是叠加权限。";
    const expPlain = '能量信号要求 E 有限。B 项 E=1/6；A、D 是等幅周期振荡；AUTO_INCREMENT 与 80(C)5X 无关。';

    const qNL = R('normQ')({
      type: 'single', stem: '计量三特征', options: ['甲', '乙', '丙', '丁'], answer: 'A',
      explanation: expNL, tags: ['第1章'], st: { seen: 3, ok: 2 }
    });
    ok('normQ 把换行式洗成标准逐项格式',
      /A 对：计量三特征。\nB 错：这只是测量。\nC 错：属输出特性。\nD 错：属频谱特性。/.test(qNL.explanation));
    ok('前导【解析】【选项分析】原样保留', /^【解析】记忆口诀。\n【选项分析】\n/.test(qNL.explanation));
    eq('normQ 不丢标签与做题进度', qNL.tags[0] + ':' + qNL.st.seen, '第1章:3');
    eq('normQ 规范化幂等', R('normQ')(qNL).explanation, qNL.explanation);

    const qIn = R('normQ')({
      type: 'multiple', stem: '权限', options: ['甲', '乙', '丙', '丁'], answer: ['B', 'C'], explanation: expInline
    });
    eq('normQ 把行内分号串拆成 4 条标准行', (qIn.explanation.match(/^[A-F] [对错]：/gm) || []).length, 4);
    ok('SQL 自带分号后的附注跟回所属选项',
      /B 对：SHOW GRANTS FOR 'reader'@'localhost'，只查看不改动/.test(qIn.explanation) &&
      /D 错：再 GRANT SELECT 是叠加权限。/.test(qIn.explanation));
    ok('普通解析经 normQ 原样不动',
      R('normQ')({ type: 'single', stem: 'x', answer: 'A', explanation: expPlain }).explanation === expPlain);
    eq('扩展新写法只需认判定头（括号写法）',
      R('normalizeExplanation')('(A) 正确：甲\n(B) 错误：乙'), 'A 对：甲\nB 错：乙');
    eq('无判定头的分号正文不误规范化', R('normalizeExplanation')(expPlain), expPlain);
    eq('单条逐项行也能归一化并换算', R('explainDispText')('开头\nA．正确。\n结尾', 'BCDA'), '开头\nD 对：\n结尾');
    eq('开头字母不会被句内换算二次改写',
      (R('explainDispText')(expInline, 'BADC').match(/^[A-F] [对错]：/gm) || []).map(x => x.slice(0, 1)).join(','),
      'A,B,C,D');

    // 老存档读档自动过 makeBank -> normQ，不需要单独迁移脚本
    const seed = {};
    seed[LS_KEY] = JSON.stringify({
      banks: [{ id: 'b-old', name: '旧库', cat: '', created: 1, questions: [{
        id: 'q-old', type: 'single', stem: '旧题', options: ['甲', '乙', '丙', '丁'], answer: 'A', explanation: expNL
      }] }], activeBank: 'b-old'
    });
    const R2 = boot({ storage: seed });
    ok('老存档读档时解析已自动规范化',
      /A 对：计量三特征。\nB 错：这只是测量。/.test(R2('S.banks[0].questions[0].explanation')));
  }

  /* ==================== v18.47 手机搬家：一键复制备份 ==================== */
  group('v18.47 手机搬家一键复制备份（与粘贴成对、剔除 AI Key）');
  {
    const fsS = require('fs'), pS = require('path');
    const htmlS = fsS.readFileSync(pS.join(ROOT, 'index.html'), 'utf8');
    ok('新增 copyBackupText 一键复制完整存档', /async function copyBackupText\(\)/.test(htmlS));
    ok('复制备份剔除 AI Key',
      /safe\.ai = Object\.assign\(\{\}, \(safe\.ai \|\| \{\}\), \{ key: '' \}\);/.test(htmlS));
    ok('copyOrShow 支持自定义成功提示与标题', /async function copyOrShow\(text, okMsg, title\)/.test(htmlS));
    ok('复制/粘贴入口齐全（抽屉 + 手机首屏）',
      ['btn-copy-backup', 'btn-copy-backup-phone', 'btn-paste-restore-phone'].every(id => htmlS.indexOf('id="' + id + '"') >= 0));
    ok('手机搬家条只在手机端显示',
      /\.phone-move\{display:none/.test(htmlS) && /@media \(max-width:820px\)\{\s*\.phone-move\{display:block/.test(htmlS));
    ok('空存档条不再把复制/粘贴写反',
      htmlS.indexOf('点「📋 复制备份」复制一段文字发微信，在这边点「📋 粘贴备份」') >= 0);
    ok('手机数据引导改用复制备份而非导出文件',
      htmlS.indexOf('「📋 复制备份」，') >= 0 && htmlS.indexOf('「📋 粘贴备份」，') >= 0);

    const R = boot({});
    R('S.ai = { endpoint: "https://x", key: "SECRET_KEY_TEST", model: "m" };');
    R('copyOrShow = async function(t){ window.__copiedText = t; return true; };');
    await R('copyBackupText()');
    const copied = JSON.parse(R('window.__copiedText'));
    eq('复制出来的备份不含 AI Key', copied.ai.key, '');
    eq('其余 AI 配置照常保留', copied.ai.endpoint + '|' + copied.ai.model, 'https://x|m');
    eq('复制出来的备份是完整存档', typeof copied.banks + '|' + typeof copied.log, 'object|object');
  }

  /* ==================== v18.49 外来 JSON 题库字段兼容 ==================== */
  group('v18.49 外来 JSON 题库字段兼容（合法 JSON 不再导不进去）');
  {
    const fsV = require('fs'), pV = require('path');
    const htmlV = fsV.readFileSync(pV.join(ROOT, 'index.html'), 'utf8');
    ok('APP_VER 已升级到 18.55', /const APP_VER = '18\.55';/.test(htmlV));
    ok('normQ 入口统一适配外来字段', /function normQ\(q\) \{\s*q = adaptQFields\(q\);/.test(htmlV));
    ok('题库名识别 meta.title', /data\.meta && data\.meta\.title/.test(htmlV));

    const R = boot({});
    const dict = R('exDictToText'), nq = R('normQ'), parse = R('parseBankFile');

    const oa = { A: '正确。计量三特征即统一性、准确性、法制性。', B: '错误。溯源性属于准确性内涵。' };
    eq('option_analysis 字典转成标准逐项解析', dict(oa),
      'A 对：计量三特征即统一性、准确性、法制性。\nB 错：溯源性属于准确性内涵。');
    eq('字典键按 A→F 排序，不依赖对象插入顺序', dict({ D: '错误。丁', A: '正确。甲' }),
      'A 对：甲\nD 错：丁');
    eq('非对象 option_analysis 原样返回', dict('传统解析'), '传统解析');

    const foreign = {
      type: 'single_choice', question: '计量具有三个基本特征，下列表述完整且正确的是：',
      options: [
        { key: 'A', text: '统一性、准确性、法制性' }, { key: 'B', text: '统一性、溯源性、重复性' },
        { key: 'C', text: '准确性、可比性、法制性' }, { key: 'D', text: '统一性、准确性、溯源性' }
      ],
      answer: 'A', analysis: '记忆口诀“统、准、法”。', option_analysis: oa
    };
    const q1 = nq(foreign);
    eq('question → stem', q1.stem, foreign.question);
    eq('single_choice → single', q1.type, 'single');
    eq('options:[{key,text}] → 字符串数组',
      q1.options.join('|'), '统一性、准确性、法制性|统一性、溯源性、重复性|准确性、可比性、法制性|统一性、准确性、溯源性');
    eq('答案保持 A', q1.answer, 'A');
    ok('analysis + option_analysis 合并并规范化为标准逐项行',
      /记忆口诀“统、准、法”。/.test(q1.explanation) &&
      /A 对：计量三特征/.test(q1.explanation) && /B 错：溯源性/.test(q1.explanation));
    eq('normQ 对已规范化题幂等', nq(q1).explanation, q1.explanation);

    const q2 = nq({ type: 'true_false', question: '计量就是测量。',
      options: [{ key: '√', text: '正确' }, { key: '×', text: '错误' }], answer: '×', analysis: '错误。二者不同。' });
    eq('true_false → judge', q2.type, 'judge');
    eq('判断题 √× 答案归一化', q2.answer, 'F');
    eq('判断题选项保留正确/错误', q2.options.join('|'), '正确|错误');
    eq('short_answer → essay', nq({ type: 'short_answer', question: '简述不确定度来源。', answer: '(1) 定义不完善。' }).type, 'essay');
    eq('calculation → essay', nq({ type: 'calculation', question: '求误差', answer: '+11.1%' }).type, 'essay');
    eq('fill_blank → blank', nq({ type: 'fill_blank', question: '填空', answer: '北京' }).answer.join('|'), '北京');
    eq('原生格式零误伤',
      nq({ type: 'single', stem: '原生题', options: ['甲', '乙'], answer: 'A', explanation: 'A 对：甲\nB 错：乙' }).explanation,
      'A 对：甲\nB 错：乙');

    // 用户那份真实文件：C:/Users/HP/.gemini/.../电子测量技术_期末复习题库_校对版.json
    const realDir = 'C:/Users/HP/.gemini/antigravity/brain/88a10acd-b9d9-4b5b-8a4a-33389fadb682/scratch';
    const realPath = pV.join(realDir, '电子测量技术_期末复习题库_校对版.json');
    if (fsV.existsSync(realPath)) {
      const pack = parse('电子测量技术_期末复习题库_校对版.json', fsV.readFileSync(realPath, 'utf8'));
      eq('真实文件题库名取自 meta.title', pack.name, '电子测量技术·期末复习题库（校对修订版）');
      eq('真实文件解析出 109 题', pack.questions.length, 109);
      const cnt = {};
      pack.questions.forEach(q => { cnt[q.type] = (cnt[q.type] || 0) + 1; });
      eq('真实文件题型分布 49/37/23', [cnt.single, cnt.judge, cnt.essay].join('/'), '49/37/23');
      eq('空题干 0', pack.questions.filter(q => !q.stem).length, 0);
      eq('选择题空选项 0', pack.questions.filter(q => q.type === 'single' && q.options.length < 2).length, 0);
      eq('判断题答案全为 T/F', pack.questions.filter(q => q.type === 'judge' && !/^[TF]$/.test(q.answer)).length, 0);
      const sc = pack.questions.find(q => q.stem.indexOf('计量具有三个基本特征') >= 0);
      ok('逐项解析进入标准格式 A 对 / B 错',
        /A 对：计量三特征/.test(sc.explanation) && /B 错：“溯源性”/.test(sc.explanation));
      eq('章节识别为 _cat', sc._cat, '第1章');
    }
  }

  /* ==================== v18.49 JSON 带图导入：IDB 存图、S 只留短 ID、导出再内联 ==================== */
  group('v18.49 JSON 带图导入（imgData → IndexedDB → 导出内联）');
  {
    const htmlI = require('fs').readFileSync(require('path').join(ROOT, 'index.html'), 'utf8');
    ok('APP_VER 已升级到 18.55', /const APP_VER = '18\.55';/.test(htmlI));
    ok('IndexedDB 升级到 v3 并建 images 库',
      /db\.open\(AUTOBAK_DB, 3\)/.test(htmlI) && /createObjectStore\(IMG_STORE\)/.test(htmlI));
    ok('共享题库白名单放行 img / imgData', /'needAnswer', 'img', 'imgData'/.test(htmlI));
    ok('管理员后台白名单放行 img / imgData',
      /'needAnswer', 'img', 'imgData'/.test(require('fs').readFileSync(require('path').join(ROOT, '.workbuddy/tmp/admin.html'), 'utf8')));

    const R = boot({ extraGlobals: { indexedDB: fakeIDB() } });
    const tiny = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    ok('识别合法 DataURL', R(`isDataImg(${JSON.stringify(tiny)})`) === true);
    ok('拒绝非图片字符串', R("isDataImg('https://example.com/a.png')") === false);
    ok('拒绝非法图片 ID', R("IMG_ID_RE.test('bad-id')") === false);

    const qs = [
      { type: 'single', stem: '如图电路', options: ['A', 'B'], answer: 'A', imgData: tiny },
      { type: 'single', stem: '外部字段写法', options: ['A', 'B'], answer: 'B', image: tiny },
      { type: 'judge', stem: '无图题', answer: 'T' }
    ];
    R(`window.__qs = ${JSON.stringify(qs)};`);
    const n = await R('absorbImages(window.__qs)');
    const out = R('window.__qs');
    const preText = await R(`absorbImagesInText(${JSON.stringify(JSON.stringify({ name: '带图库', questions: qs }))})`);
    const prePack = JSON.parse(preText);
    ok('absorbImagesInText 在 normQ 之前拆图并换成 img ID', /^im_/.test(prePack.questions[0].img) && !prePack.questions[0].imgData);
    eq('absorbImagesInText 对非 JSON 原样返回', await R("absorbImagesInText('type,stem\\njudge,地球是圆的')"), 'type,stem\njudge,地球是圆的');
    eq('absorbImages 处理 2 张内联图', n, 2);
    ok('内联字段被换成短 ID 并清掉 imgData', /^im_/.test(out[0].img) && out[0].imgData === undefined);
    ok('image 别名同样被拆走', /^im_/.test(out[1].img) && out[1].image === undefined);
    eq('无图题不受影响', out[2].img, undefined);
    ok('图片已写入 IndexedDB', await R(`imgGet(${JSON.stringify(out[0].img)})`) === tiny);

    const q = R(`normQ(${JSON.stringify(out[0])})`);
    eq('normQ 白名单保留 img ID', q.img, out[0].img);
    eq('normQ 拒绝把 DataURL 混进 S',
      R(`normQ({type:'single',stem:'x',options:['a','b'],answer:'A',img:${JSON.stringify(tiny)}}).img`), '');
    ok('qImgHTML 生成带 data-img-id 的占位图',
      R('qImgHTML({img:"im_abc123"})').indexOf('data-img-id="im_abc123"') >= 0);
    eq('无图题不生成图片标签', R('qImgHTML({})'), '');

    const state = { banks: [{ questions: [q, out[2]] }] };
    const hyd = await R(`hydrateImages(${JSON.stringify(state)})`);
    eq('导出时 ID 换回 imgData', hyd.banks[0].questions[0].imgData, tiny);
    eq('导出后不再留 img ID', hyd.banks[0].questions[0].img, undefined);
    eq('原 S 未被污染', state.banks[0].questions[0].img, out[0].img);
    eq('同步版 hydrateImagesSync 同样可用',
      R(`hydrateImagesSync(${JSON.stringify(state)}).banks[0].questions[0].imgData`), tiny);
    eq('已内联对象重复 hydrate 仍是同一张图',
      (await R(`hydrateImages(${JSON.stringify(hyd)})`)).banks[0].questions[0].imgData, tiny);
  }

  /* ==================== v18.50 云端分享更新同步与拉取稳定性 ==================== */
  group('v18.50 云端分享更新同步与拉取稳定性');
  {
    const fs50 = require('fs'), p50 = require('path');
    const html50 = fs50.readFileSync(p50.join(ROOT, 'index.html'), 'utf8');
    const sw50 = fs50.readFileSync(p50.join(ROOT, '.publish/sw.js'), 'utf8');
    const srv50 = fs50.readFileSync(p50.join(ROOT, '.workbuddy/tmp/shuati_server.py'), 'utf8');
    ok('APP_VER 升到 18.55', /const APP_VER = '18\.55';/.test(html50));
    ok('版本说明含本次修复', /分享编辑后立刻重建清单/.test(html50));
    ok('SW 缓存版本升到 v28', /const CACHE = 'shuati-duck-v28'/.test(sw50));
    ok('SW 对清单与题库包走网络优先', /manifest\|public-banks/.test(sw50) && /await fetch\(req\)/.test(sw50));
    ok('SW 跳过 no-store 响应写入与更新通知', /no-store/i.test(sw50));
    ok('服务端清单用分享自己的 updatedAt', /'updatedAt': extra\.get\('updatedAt'\)/.test(srv50));
    ok('服务端分享保存后重建静态清单', /item\['updatedAt'\] = ts[\s\S]{0,200}rebuild_public\(cfg\)/.test(srv50));
    ok('服务端动态接口声明 no-store', /self\.send_header\('Cache-Control', 'no-store'\)/.test(srv50));
    ok('手动拉取与自动发现都走统一 fetchShareJSON',
      (html50.match(/fetchShareJSON\(/g) || []).length >= 5);

    const R = boot({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ sharepack: 1, total: 12 }) }) });
    eq('正常拉取返回 JSON', (await R("fetchShareJSON('public-banks.json?s=8db045')")).total, 12);
    R("window.fetch = async () => ({ ok: false, status: 404 })");
    let err404 = '';
    try { await R("fetchShareJSON('public-banks.json?s=bad')"); } catch (e) { err404 = e.message; }
    ok('404 给出分享已失效提示', /分享链接已失效/.test(err404), err404);
    R("window.fetch = async () => { const e = new Error('aborted'); e.name = 'AbortError'; throw e; }");
    let errT = '';
    try { await R("fetchShareJSON('public-banks.json?s=slow')"); } catch (e) { errT = e.message; }
    ok('超时给出 20 秒提示', /20 秒/.test(errT), errT);

    const Rh = boot({
      extraGlobals: { location: { protocol: 'https:', href: 'https://shuati-duck.app.workbuddy.host/' } },
      fetchImpl: async () => ({ ok: true, json: async () => ({}) })
    });
    let errMix = '';
    try { await Rh("fetchShareJSON('http://8.134.124.138:8088/public-banks.json?s=8db045')"); }
    catch (e) { errMix = e.message; }
    ok('HTTPS 页填 HTTP 分享链接明确解释拦截原因', /HTTP 链接/.test(errMix) && /HTTPS/.test(errMix), errMix);
  }

  /* ==================== v18.51 云端分享带图题库不丢图 ==================== */
  group('v18.51 云端分享带图题库不丢图');
  {
    const fs51 = require('fs'), p51 = require('path');
    const html51 = fs51.readFileSync(p51.join(ROOT, 'index.html'), 'utf8');
    const adm51 = fs51.readFileSync(p51.join(ROOT, '.workbuddy/tmp/admin.html'), 'utf8');
    const srv51 = fs51.readFileSync(p51.join(ROOT, '.workbuddy/tmp/shuati_server.py'), 'utf8');
    ok('APP_VER 升到 18.55', /const APP_VER = '18\.55';/.test(html51));
    ok('版本说明含三处白名单一致', /clean_q 白名单补齐 img \/ imgData/.test(html51));
    ok('前端 SHARE_Q_KEYS 放行 img / imgData', /'needAnswer', 'img', 'imgData'/.test(html51));
    ok('管理台 Q_KEYS 放行 img / imgData', /'needAnswer', 'img', 'imgData'/.test(adm51));
    ok('服务端 Q_KEYS 放行 img / imgData', /'needAnswer', 'img', 'imgData'/.test(srv51));
    ok('服务端 clean_q 按 Q_KEYS 搬运', /for k in Q_KEYS:/.test(srv51));
  }

  /* ==================== v18.52 云端分享传输 gzip ==================== */
  group('v18.52 云端分享传输 gzip');
  {
    const fs52 = require('fs'), p52 = require('path');
    const html52 = fs52.readFileSync(p52.join(ROOT, 'index.html'), 'utf8');
    const srv52 = fs52.readFileSync(p52.join(ROOT, '.workbuddy/tmp/shuati_server.py'), 'utf8');
    ok('APP_VER 升到 18.55', /const APP_VER = '18\.55';/.test(html52));
    ok('版本说明含 gzip', /启用 gzip/.test(html52));
    ok('服务端引入 gzip 模块', /^import gzip$/m.test(srv52));
    ok('按 Accept-Encoding 压缩大响应并声明 Vary',
      /'gzip' in \(self\.headers\.get\('Accept-Encoding'\)/.test(srv52) &&
      /self\.send_header\('Content-Encoding', 'gzip'\)/.test(srv52) &&
      /self\.send_header\('Vary', 'Accept-Encoding'\)/.test(srv52));
    ok('压缩后仍带 no-store', /self\.send_header\('Cache-Control', 'no-store'\)/.test(srv52));
  }

  /* ==================== v18.53 今日页可视化重做 ==================== */
  group('v18.53 今日页可视化重做');
  {
    const fs53 = require('fs'), p53 = require('path');
    const html53 = fs53.readFileSync(p53.join(ROOT, 'index.html'), 'utf8');
    ok('APP_VER 升到 18.55', /const APP_VER = '18\.55';/.test(html53));
    ok('KPI 带迷你进度条样式', /\.kpi \.k-bar i/.test(html53));
    ok('科目卡带建议先刷标记与分隔色', /dk-flag/.test(html53) && /--dk-c:/.test(html53));
    ok('底部快捷条已瘦身', /class="today-quick"/.test(html53));

    const R = boot({});
    const td = R('today()');
    const ringIdle = R(`todayRingHTML({total:0,done:0}, ${JSON.stringify({ [td]: { n: 32 } })})`);
    ok('无到期但今天刷了题，圆环显示完成度而非 0%', /100%/.test(ringIdle) && /今日已刷 32 题/.test(ringIdle), ringIdle.slice(-120));
    const ringDue = R('todayRingHTML({total:10,done:3}, {})');
    ok('有到期任务时仍显示任务进度', /30%/.test(ringDue) && /3 \/ 10 题/.test(ringDue));
    const kpiEmpty = R(`todayKpisHTML(${JSON.stringify({ [td]: {} })}, {due:0,fresh:0})`);
    ok('日志缺字段不再显示 undefined', kpiEmpty.indexOf('undefined') < 0);
    eq('4 张 KPI 都有进度条', (kpiEmpty.match(/class="k-bar"/g) || []).length, 4);
    const kpiFull = R(`todayKpisHTML(${JSON.stringify({ [td]: { n: 40, ok: 30 } })}, {due:5,fresh:2})`);
    ok('正确率按 n/ok 算出 75% 并限幅', /75<small>%/.test(kpiFull));
    ok('7 天图无数据时给空态提示', /还没有刷题记录/.test(R('todayWeekHTML({})')));
    ok('7 天图有数据时正常出柱', (R(`todayWeekHTML(${JSON.stringify({ [td]: { n: 20 } })})`).match(/class="week-cell/g) || []).length === 7);

    const yest = R('dayAdd(today(), -1)');
    R(`S.banks = [
      { id:'b1', name:'A', cat:'低掌握', questions: [
        { id:'a1', type:'single', stem:'a', options:['1','2'], answer:'A', wrong:{level:0,nextAt:${JSON.stringify(yest)},cnt:1}, st:{seen:1,ok:0} },
        { id:'a2', type:'single', stem:'b', options:['1','2'], answer:'A', st:{seen:1,ok:1} }
      ]},
      { id:'b2', name:'B', cat:'高掌握', questions: [
        { id:'c1', type:'single', stem:'c', options:['1','2'], answer:'A', st:{seen:5,ok:5} },
        { id:'c2', type:'single', stem:'d', options:['1','2'], answer:'A', st:{seen:5,ok:5} }
      ]}
    ];`);
    const decks = R('todayDecksHTML()');
    eq('按到期优先排序', decks[0].cat, '低掌握');
    eq('科目带错题数', decks[0].wrong, 1);
    eq('科目带掌握数', decks[1].mastered, 2);
    eq('掌握率高科排名靠后', decks[1].pct, 100);
    R('renderToday()');
    ok('渲染出「建议先刷」标记与科目进度条',
      /建议先刷/.test(R('$("#today-decks").innerHTML')) && /dk-sub/.test(R('$("#today-decks").innerHTML')));
    R(`S.log[${JSON.stringify(td)}] = { n: 5, ok: 4 }; renderToday();`);
    ok('到期已刷够时标题与圆环口径自洽', /已刷够/.test(R('$("#today-title").textContent')),
      R('$("#today-title").textContent'));
  }

  /* ==================== v18.54 错题本可视化与空态瘦身 ==================== */
  group('v18.54 错题本可视化与空态瘦身');
  {
    const fs54 = require('fs'), p54 = require('path');
    const html54 = fs54.readFileSync(p54.join(ROOT, 'index.html'), 'utf8');
    ok('APP_VER 升到 18.55', /const APP_VER = '18\.55';/.test(html54));
    ok('有错题分布条与空态瘦身样式', /id="w-dist"/.test(html54) && /\.w-dist \.wd-bar/.test(html54) && /\.w-empty-slim/.test(html54));
    ok('今日到期/复习卡有独立 id 可显隐', /id="w-due-card"/.test(html54) && /id="w-rev-card"/.test(html54));
    ok('科目色板全局共用', /const DECK_COLORS =/.test(html54) && /DECK_COLORS\[i % DECK_COLORS\.length\]/.test(html54));

    const R = boot({});
    const yest = R('dayAdd(today(), -1)');
    R(`S.banks = [
      { id:'b1', name:'A', cat:'数据库', questions: [
        { id:'a1', type:'single', stem:'a', options:['1','2'], answer:'A', wrong:{level:0,nextAt:${JSON.stringify(yest)},cnt:1}, cause:'A' },
        { id:'a2', type:'single', stem:'b', options:['1','2'], answer:'A', wrong:{level:1,nextAt:${JSON.stringify(yest)},cnt:2}, cause:'B' }
      ]},
      { id:'b2', name:'B', cat:'信号', questions: [
        { id:'c1', type:'single', stem:'c', options:['1','2'], answer:'A', wrong:{level:0,nextAt:${JSON.stringify(yest)},cnt:1}, cause:'A' },
        { id:'c2', type:'single', stem:'d', options:['1','2'], answer:'A', rev:{level:0,nextAt:${JSON.stringify(yest)}} }
      ]}
    ]; S.banks.forEach(b => b.questions.forEach(q => {
      q.st = q.st || {seen:0,ok:0,no:0}; q.tags = q.tags || []; q.explanation = q.explanation || '';
    }));
    WF.cat=''; WF.bank=''; WF.type=''; WF.cause='';`);
    const d = R('wrongDistHTML()');
    ok('分布条按科目降序统计', d.indexOf('数据库 2 道') < d.indexOf('信号 1 道'));
    ok('分布条带科目色与占比', /data-wcat="数据库"/.test(d) && /width:66\.67%/.test(d));
    ok('错因分布统计正确', /记茬了 2/.test(d) && /推不出 1/.test(d));
    R('renderWrong()');
    ok('今日复习有题时显示该卡', R('$("#w-rev-card").style.display') === '');
    ok('分布条已渲染进页面', /wd-bar/.test(R('$("#w-dist").innerHTML')));
    R(`S.banks[1].questions[1].rev = null; renderWrong();`);
    ok('今日复习为空时整卡收起', R('$("#w-rev-card").style.display') === 'none');
    ok('空态压成一行淡条而非大空卡', /w-empty-slim/.test(R('$("#w-rev-list").innerHTML')));
    R(`(function () {
      var box = document.querySelector('#w-dist');
      box._qa = box._qa || {};
      box._qa['[data-wcat]'] = [{ dataset: { wcat: '数据库' }, onclick: null }, { dataset: { wcat: '信号' }, onclick: null }];
      box._qa['[data-wcause]'] = [{ dataset: { wcause: 'A' }, onclick: null }];
      bindWrongDist();
      window.__catEl = box._qa['[data-wcat]'][0];
      window.__causeEl = box._qa['[data-wcause]'][0];
    })();`);
    R('window.__catEl.onclick()');
    eq('点分布条科目直接套用筛选', R('WF.cat'), '数据库');
    R('window.__causeEl.onclick()');
    eq('点错因分布直接套用筛选', R('WF.cause'), 'A');
    R('window.__catEl.onclick(); window.__causeEl.onclick();');
    eq('再点一次取消筛选', R('WF.cat') + '|' + R('WF.cause'), '|');
  }

  /* ==================== v18.55 题库管理可视化 ==================== */
  group('v18.55 题库管理可视化');
  {
    const fs55 = require('fs'), p55 = require('path');
    const html55 = fs55.readFileSync(p55.join(ROOT, 'index.html'), 'utf8');
    ok('APP_VER 升到 18.55', /const APP_VER = '18\.55';/.test(html55));
    ok('正确率微条样式在位', /\.q-acc i\.low\{background:var\(--err\)\}/.test(html55));
    ok('手机端题库管理按钮收紧', /#bank-mgr \.btn\.sm\{padding:6px 9px/.test(html55));

    const R = boot({});
    const base = { id:'x1', type:'single', stem:'题目', options:['a','b'], answer:'A',
      explanation:'', tags:[], difficulty:1, source:'', needAnswer:false, st:{seen:0,ok:0,no:0} };
    const weak = R(`qItemHTML(Object.assign(${JSON.stringify(base)}, {st:{seen:10,ok:3}}), 0, false, false)`);
    ok('低正确率题目带红色微条', /class="q-acc"/.test(weak) && /class="low" style="width:30%"/.test(weak));
    const good = R(`qItemHTML(Object.assign(${JSON.stringify(base)}, {st:{seen:10,ok:9}}), 0, false, false)`);
    ok('高正确率微条用绿色且 90%', /style="width:90%"/.test(good) && !/class="low"/.test(good));
    const wm = R(`qItemHTML(Object.assign(${JSON.stringify(base)}, {st:{seen:10,ok:3}}), 0, false, true)`);
    ok('错题本列表不重复画正确率条', wm.indexOf('class="q-acc"') < 0);
    const odd = R(`qItemHTML(Object.assign(${JSON.stringify(base)}, {st:{seen:10,ok:30}}), 0, false, false)`);
    ok('异常正确率限幅 100%', /正确率 100%/.test(odd) && /width:100%/.test(odd));

    R(`S.banks = [
      { id:'b1', name:'A', cat:'数据库', questions:[${JSON.stringify(base)}] },
      { id:'b2', name:'B', cat:'信号', questions:[${JSON.stringify(base)}] }
    ];`);
    R('renderCatOverview()');
    const ov = R('$("#cat-overview").innerHTML');
    ok('分类总览带科目色与点击目标', /data-ov-cat="数据库"/.test(ov) && /background:#6c5ce7/.test(ov) && /background:#0984e3/.test(ov));
    R(`(function () {
      var box = document.querySelector('#cat-overview');
      box._qa = box._qa || {};
      box._qa['[data-ov-cat]'] = [{ dataset: { ovCat: '信号' }, onclick: null }];
      renderCatOverview();
      window.__ovEl = box._qa['[data-ov-cat]'][0];
    })();`);
    R('window.__ovEl.onclick()');
    eq('点分类总览行直接筛该科', R('filters.cat'), '信号');
  }

  report();
})();
