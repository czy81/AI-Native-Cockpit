// 初始数据：6 个示例部门。店名、账号、数字全部是虚构的示例，可以在"设置"里改成自己的业务
import type { Dept, Item, Todo, World } from './types.ts';
import { hm, md, weekAxis } from './util.ts';
import { refreshKb } from './kb.ts';

let seed = 20261106;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function series(base: number, spread: number, startAt = 0, todayFactor = 0.35) {
  const { today } = weekAxis();
  return Array.from({ length: 14 }, (_, i) => {
    if (i < startAt || i > today) return 0;
    const v = base + (rnd() - 0.4) * spread;
    return Math.max(0, Math.round(i === today ? v * todayFactor : v));
  });
}

const mock = { type: 'mock' as const };
const it = (p: Omit<Item, 'connector'> & { connector?: Item['connector'] }): Item => ({ connector: mock, ...p });

/** 星沙湾：景区里分"景区"和"餐厅"两个板块。卡片上的数是景区的游客，餐厅单独记 */
function bay(): Item {
  const scenic = series(900, 450);
  const metrics: Item['metrics'] = [['本周游客', '6,110', '上周全周 7,850'], ['今日入园', '754', '承载 5,000'], ['门票', '¥18.7万', '均价 ¥60'], ['评分', '4.5', '差评 3 条']];
  return it({
    id: 'bay', name: '星沙湾', sub: '景区 754 · 餐厅 312 人', value: '6,110', delta: '本周游客', series: scenic, metrics,
    note: '分景区和餐厅两个板块。景区这两天风浪大，海上项目暂停；餐厅风浪天室内座位不够，排队超过 30 分钟。',
    parts: [
      { name: '景区', series: scenic, metrics, note: '海湾景区，这两天风浪大，海上项目暂停，只开沙滩和观景台。' },
      { name: '餐厅', series: series(9500, 4000), sensitive: true,
        metrics: [['本周营业额', '¥6.8万', '上周全周 ¥8.9万'], ['今日就餐', '312 人', '翻台 2.4 次'], ['客单价', '¥86', ''], ['评分', '4.3', '差评 2 条']],
        note: '海景餐厅，海鲜套餐卖得最好；风浪天室内座位不够，排队超过 30 分钟，已报 CEO 考虑加临时座位。' },
    ],
  });
}

export function makeDepts(): Dept[] {
  const { today } = weekAxis();
  return [
    {
      id: 'ecom', name: '电商 Agent', role: '电商', tabName: '电商', template: 'ecom', color: '#ff8a3d', icon: 'bag',
      big: '$413', bigLabel: '本周销售', last: '08:05', next: '10:30', down: '派活 4 件', up: '日报 08:05',
      times: ['08:05', '10:30', '16:30'],
      duty: '管四家网店（跨境店、手作店、两家独立站）。每次上岗拉订单、访问和收藏数据，算本周销售和毛利；发现退款、差评、断货、转化异常就报给 CEO。上新、改价、开广告这类要花钱或改方向的事不要自己做，交给 CEO。',
      series: series(80, 90, 9), sensitive: true,
      metrics: [['本周销售', '$412.50', '上周全周 $268.30'], ['订单 · 件数', '13 单 · 16 件'], ['本周毛利', '$51.20', '毛利率 12%'], ['在跟问题', '4 件']],
      note: '每天 08:05 / 10:30 / 16:30 拉四家店的订单和访问；新品上架、改价这类要花钱或改方向的，交 CEO 再上报你拍板。',
      issues: ['PT-0007 手作店 店铺 B：3 个手作新品待上架', 'PT-0001 独立站 店铺 D：开 Google 免费商品展示', 'PT-0010 跨境店补单、费用估算核查'],
      items: [
        it({ id: 'amz', name: '跨境店', sub: '店铺 A', value: '$96.40', delta: '本周', series: series(20, 30, 9), sensitive: true, unit: '$',
          metrics: [['本周销售', '$96.40', '上周全周 $268.30'], ['本周单数', '2', '2 件'], ['本周毛利', '$51.20', '毛利率 53%'], ['访问（近 7 天）', '752', '转化 0.27%']],
          note: '下单金额按每天 08:00 快照相减；平台费 − 代发厂 成本（按金额估算的 50%）≈ 毛利，每天出一版。' }),
        it({ id: 'etsy', name: '手作店', sub: '店铺 B', value: '$316.10', delta: '本周', series: series(60, 70, 10), sensitive: true, unit: '$',
          metrics: [['本周销售', '$316.10', '上周全周 —'], ['本周单数', '11', '14 件'], ['昨天新增浏览', '2,121', '每天 08:00 快照相减'], ['收藏 / 评分', '356 / 4.6', '累计评价 124']],
          note: '新店，历史数据不全；手作店 的费用要授权才读得到，毛利暂时算不出。' }),
        it({ id: 'shopc', name: '独立站', sub: '店铺 C', value: '$0.00', delta: '本周', series: series(1, 2, 11), sensitive: true, unit: '$',
          metrics: [['本周销售', '$0.00'], ['访问', '94', '本周'], ['加购', '2'], ['上新', '5', '件']],
          note: '刚开的店，访问量还小；独立站 每天采集一次 + 新品上架后入表。' }),
        it({ id: 'shopd', name: '独立站', sub: '店铺 D', value: '$0.00', delta: '本周', series: series(1, 2, 11), sensitive: true, unit: '$',
          metrics: [['本周销售', '$0.00'], ['访问', '61', '本周'], ['加购', '0'], ['上新', '3', '件']],
          note: '家纺店，等你拍板是否开 Google 免费商品展示（PT-0001）。' }),
      ],
    },
    {
      id: 'content', name: '内容 Agent', role: '内容', tabName: '内容', template: 'content', color: '#3aa0ff', icon: 'screen',
      big: '+1.15万', bigLabel: '本周新增触达', last: '08:16', next: '12:00', down: '采集 3 次/天', up: '汇报 08:16',
      times: ['08:16', '12:00', '20:00'],
      duty: '管 6 个内容账号（短视频主号、短视频副号、直播号、中视频号、图文号、海外号）。每次上岗采集粉丝、播放、阅读；挑出表现好的选题；超过 3 天没发内容要提醒 CEO；遇到商务合作邀约报给 CEO。',
      series: series(4200, 3000, 9),
      metrics: [['粉丝合计', '95,048', '6 个号'], ['本周新增粉丝', '+80', '上周全周 +62'], ['本周曝光', '11,450', '播放 / 阅读 / 曝光'], ['本周新发', '0 条', '3 天没发了']],
      note: '每天 3 次采集短视频主副号、直播号、中视频号、图文号、海外号；挑出表现好的选题报给 CEO，CEO 提醒你要不要发。',
      items: [
        it({ id: 'dy1', name: '短视频主号', sub: '播放 +1.09万', value: '6.23万', delta: '+74 粉', deltaTone: 'up', series: series(2200, 1600, 9), kind: 'level',
          metrics: [['粉丝', '62,300', '10/21 校准'], ['本周新增粉丝', '+74', '上周全周 +51'], ['本周新增播放', '+10,872', ''], ['本周新发', '0', '']], note: '作品列表 3 天没更新了，选题已经报给 CEO。' }),
        it({ id: 'dy2', name: '短视频副号', sub: '播放 +0', value: '1.84万', delta: '粉丝', series: series(300, 300, 9), kind: 'level',
          metrics: [['粉丝', '18,400', '10/16 校准'], ['本周新增粉丝', '±0', ''], ['本周新增播放', '±0', ''], ['本周新发', '0', '']], note: '小号暂停更新，只做数据跟踪。' }),
        it({ id: 'sph', name: '直播号', sub: '播放 +137', value: '9,610', delta: '+1 粉', deltaTone: 'up', series: series(120, 120, 9), kind: 'level',
          metrics: [['粉丝', '9,610', ''], ['本周新增粉丝', '+1', ''], ['本周新增播放', '+137', ''], ['本周新发', '0', '']], note: '直播号数据每天 20:00 采集一次。' }),
        it({ id: 'bili', name: '中视频号', sub: '播放 +303', value: '3,920', delta: '+7 粉', deltaTone: 'up', series: series(90, 80, 9), kind: 'level',
          metrics: [['粉丝', '3,920', ''], ['本周新增粉丝', '+7', '从 10/19 起'], ['本周新增播放', '+303', ''], ['本周新发', '0', '']], note: '中视频号评论区有 2 条合作咨询，已转给助理 Agent。' }),
        it({ id: 'gzh', name: '图文号', sub: '阅读 +53', value: '640', delta: '+1 粉', deltaTone: 'up', series: series(20, 20, 9), kind: 'level',
          metrics: [['粉丝', '640', ''], ['本周新增粉丝', '+1', ''], ['本周阅读', '+53', ''], ['本周新发', '0', '']], note: '图文号按周汇总。' }),
        it({ id: 'x', name: '海外号', sub: '曝光 +178', value: '178', delta: '−3 粉', deltaTone: 'down', series: series(30, 30, 9), kind: 'level',
          metrics: [['粉丝', '178', ''], ['本周新增粉丝', '−3', ''], ['本周曝光', '+178', ''], ['本周新发', '0', '']], note: '海外号掉粉，CEO 判断暂不处理。' }),
      ],
    },
    {
      id: 'scenic', name: '景区 Agent', role: '景区', tabName: '景区', template: 'scenic', color: '#38d27a', icon: 'mountain',
      big: '3.86万', bigLabel: '本周游客', last: '13:00', next: '18:00', down: '巡园 3 次/天', up: '日报 18:00',
      times: ['09:00', '13:00', '18:00'],
      duty: '管 4 个景区（雪境乐园、花海谷、古城府、星沙湾）。每次上岗拉入园人数、门票和二次消费、游客评分；客流接近承载上限、差评集中、设备或项目停运这类事报给 CEO。调票价、加开场次、签合作这类要花钱或改方向的事交给 CEO。',
      series: series(5500, 2500),
      metrics: [['本周游客', '38,620', '上周全周 52,410'], ['今日入园', '5,106', '4 个景区合计'], ['门票收入', '¥186.4万', '本周'], ['平均评分', '4.6', '差评 12 条']],
      note: '每天 09:00 / 13:00 / 18:00 巡园三次，拉入园、门票和评分；客流快到承载上限、项目停运马上报 CEO。',
      issues: ['PT-0002 雪境乐园周六预计客流超承载 85%，加开 2 个检票口', 'PT-0008 星沙湾夜场演出合作合同，等对方回签'],
      items: [
        it({ id: 'snow', name: '雪境乐园', sub: '今日入园 2,184', value: '1.52万', delta: '本周游客', series: series(2200, 1000),
          metrics: [['本周游客', '15,230', '上周全周 21,060'], ['今日入园', '2,184', '承载 6,000'], ['门票', '¥98.6万', '均价 ¥168'], ['评分', '4.7', '差评 3 条']],
          note: '室内恒温冰雪馆，周末客流最大；接近承载 85% 时报 CEO 加开检票口。' }),
        it({ id: 'flower', name: '花海谷', sub: '今日入园 1,306', value: '9,860', delta: '本周游客', series: series(1400, 700),
          metrics: [['本周游客', '9,860', '上周全周 14,320'], ['今日入园', '1,306', '承载 8,000'], ['门票', '¥39.4万', '均价 ¥98'], ['评分', '4.4', '差评 5 条']],
          note: '花期进入尾声，差评集中在观光车排队；新一季花海 12 月下旬开放。' }),
        it({ id: 'palace', name: '古城府', sub: '今日入园 862', value: '7,420', delta: '本周游客', series: series(1050, 500),
          metrics: [['本周游客', '7,420', '上周全周 9,180'], ['今日入园', '862', '承载 3,000'], ['门票', '¥29.7万', '均价 ¥80'], ['评分', '4.8', '差评 1 条']],
          note: '古建筑群，人工讲解预约已满；夜游灯光秀每晚 19:30。' }),
        bay(),
      ],
    },
    {
      id: 'shop', name: '购物店 Agent', role: '购物店', tabName: '购物店', template: 'shop', color: '#ff5468', icon: 'gem',
      big: '¥28.6万', bigLabel: '本周销售', last: '15:00', next: '21:00', down: '派活 2 件', up: '日报 21:00',
      times: ['10:00', '15:00', '21:00'],
      duty: '管 2 家购物店（茶叶店、文创店）。每次上岗拉进店人数、成交单数和销售额，算成交率和客单价；退货、投诉、库存不足、返点对不上这类事报给 CEO。调价、做促销、进大货这类要花钱的事交给 CEO。',
      series: series(40000, 20000), sensitive: true,
      metrics: [['本周销售', '¥28.6万', '上周全周 ¥41.2万'], ['进店人数', '3,412', '团队 86 个'], ['成交率', '18.6%', '635 单'], ['客单价', '¥450', '']],
      note: '每天 10:00 / 15:00 / 21:00 拉两家店的进店、成交和销售额；退货、投诉、缺货报 CEO，要花钱的事你拍板。',
      issues: ['PT-0003 茶叶店 2 笔团队退货核查，确认是否全额退款'],
      items: [
        it({ id: 'agar', name: '茶叶', sub: '本周 262 单', value: '¥12.4万', delta: '本周', series: series(17000, 9000), sensitive: true, unit: '¥',
          metrics: [['本周销售', '¥12.4万', '上周全周 ¥17.9万'], ['进店人数', '1,688', ''], ['成交', '262 单', '成交率 15.5%'], ['客单价', '¥473', '']],
          note: '绿茶和红茶卖得最好；有 2 笔团队退货在核查。' }),
        it({ id: 'jewel', name: '文创', sub: '本周 373 单', value: '¥16.2万', delta: '本周', series: series(23000, 11000), sensitive: true, unit: '¥',
          metrics: [['本周销售', '¥16.2万', '上周全周 ¥23.3万'], ['进店人数', '1,724', ''], ['成交', '373 单', '成交率 21.6%'], ['客单价', '¥434', '']],
          note: '明信片走量；冰箱贴每周上一批新款。' }),
      ],
    },
    {
      id: 'ops', name: '运营 · 知识库', role: '运营', template: 'generic', special: 'knowledge', color: '#9b7bff', icon: 'db',
      big: '0', bigLabel: '上次入库条目', last: '还没跑过', next: '22:30', down: '每晚沉淀', up: '入库 0 条',
      times: ['22:30'],
      duty: '每晚把当天各部门的日报、CEO 的决定和你的拍板整理成知识卡，存进知识库，让任何 Agent 接手都知道公司全貌。只记事实和结论，不记流水账；值得改流程的地方写成"知识提案"。',
      // 卡片和三个子项上的数都由 kb.ts 的 refreshKb 按真实数据算，这里只占位
      series: [],
      metrics: [],
      note: '每晚 22:30 把当天各部门的新东西沉淀进知识库；所有 Agent 随时能查，换任何 Agent 接手都知道公司全貌。',
      items: [
        it({ id: 'kb1', name: '知识沉淀', sub: '', value: '', delta: '', series: [], metrics: [], note: '' }),
        it({ id: 'kb2', name: '知识提案', sub: '', value: '', delta: '', series: [], metrics: [], note: '' }),
        it({ id: 'kb3', name: '状态快照', sub: '', value: '', delta: '', series: [], metrics: [], note: '' }),
      ],
    },
    {
      id: 'assistant', name: '助理 Agent', role: '助理', template: 'generic', color: '#ffc53d', icon: 'trophy',
      big: '0', bigLabel: '个比赛快截止', last: '07:35', next: '明天 07:30', down: '每天巡检', up: '新发现 16',
      times: ['07:35'],
      duty: '创始人的个人助理：每天巡检行业比赛、行业论坛、合适的职位和社交活动，按创始人过去参加最多的类型排序，统一放进日程，快截止或快开始的提前提醒。要报名、要付费的报给 CEO。',
      series: series(10, 8, 9),
      metrics: [['行业比赛', '5', '新发现 · 快截止 0'], ['行业论坛', '11', '30 天内开幕 84 场'], ['职位', '4', '今天'], ['日程安排', '5', '7 天内 11 件']],
      note: '我的个人助理：盯行业比赛、行业论坛、职位和社交活动，统一放进日程，到时间提醒我。',
      items: [
        it({ id: 'a1', name: '行业比赛', sub: '快截止 0 个 · 今天…', value: '5', delta: '新发现', series: series(2, 2, 9), metrics: [['新发现', '5'], ['快截止', '0'], ['已报名', '1'], ['奖金池', '$120k']], note: '行业比赛扫描，每天 07:30。' }),
        it({ id: 'a2', name: '行业论坛', sub: '30 天内开幕 84 场', value: '11', delta: '新发现', series: series(4, 3, 9), metrics: [['新发现', '11'], ['30 天内', '84 场'], ['建议参加', '3'], ['线上', '6']], note: '按你过去参加最多的类型排序。' }),
        it({ id: 'a3', name: '职位', sub: '今天 · 部分完成', value: '4', delta: '条', series: series(2, 2, 9), metrics: [['今天', '4 条'], ['全球扫描', '完成 3/4 区'], ['匹配度 >80%', '1'], ['已投', '0']], note: '全球职位扫描 skill。' }),
        it({ id: 'a4', name: '日程安排', sub: '7 天内 11 件', value: '5', delta: '件今天', series: series(3, 3, 9), metrics: [['今天', '5 件'], ['7 天内', '11 件'], ['冲突', '0'], ['下一件', '14:00']], note: '所有比赛、论坛、职位面试都会进日程，到点提醒。' }),
      ],
    },
  ];
}

const initLogs: [string, string][] = [
  ['知识管家', `知识沉淀 ${md(-1)}：新增 1 条：内容更新节奏`],
  ['CEO', 'fix(总览)：内容 Agent 按一天 3 次采集刷新，每晚 22 点汇总'],
  ['内容', 'fix(内容)：短视频副号作品列表不再漏抓（12 个作品）'],
  ['运营', `状态快照 ${md(-1)}`],
  ['CEO', '经营：PT-0012 派给电商'],
  ['CEO', '经营：PT-0010 派给电商'],
  ['运营', `夜间例程 ${md(0)}：目录、改动记录、状态看板、增量结果`],
  ['CEO', '巡视：各岗位没变化'],
  ['购物店', '日报：茶叶 ¥12.4万，文创 ¥16.2万，成交率 18.6%'],
  ['CEO', '巡视：发现变化，叫 CEO 看过'],
  ['景区', '巡园完成：4 个景区今日入园 5,106 人'],
  ['助理', '每天巡检：行业比赛 +5，行业论坛 +11，职位 +4'],
  ['电商', '日报：本周销售 $412.50，13 单'],
  ['内容', '汇报：本周新增触达 +1.15 万'],
  ['CEO', '向创始人汇报：等你拍板 3 件，CEO 在做 4 件'],
];

const PROFIT = '跨境店：下单金额 − 平台费（佣金 + 物流）− 代发厂 成本 ≈ 毛利；手作店 费用要授权后才能读到。';
const ago = (days: number) => new Date(Date.now() - days * 86400000).toISOString();

function seedTodos(): Todo[] {
  return [
    { id: 't7', code: 'PT-0007', pri: 'P0', title: '手作店 店铺 B：确认并上架 3 个手作新品（S01、S02、S03）', dept: 'ecom', status: 'wait', owner: '等你拍板', due: md(0), dueKind: '复查', notes: [] },
    { id: 't1', code: 'PT-0001', pri: 'P0', title: '独立站 店铺 D：开 Google 免费商品展示', dept: 'ecom', status: 'wait', owner: '等你拍板', due: md(4), dueKind: '到期', notes: [] },
    { id: 't5', code: 'PT-0005', pri: 'P0', title: '手作店 店铺 B 的手作新品：小范围试价，名品文案分批统一', dept: 'ecom', status: 'wait', owner: '等你拍板', due: md(4), dueKind: '到期', notes: [] },
    { id: 't2', code: 'PT-0002', pri: 'P1', title: '雪境乐园周六预计客流超承载 85%，加开 2 个检票口', dept: 'scenic', status: 'ceo', owner: 'CEO 在做', due: md(0), dueKind: '复查', notes: [] },
    { id: 't3', code: 'PT-0003', pri: 'P1', title: '茶叶店 2 笔团队退货核查，确认是否全额退款', dept: 'shop', status: 'ceo', owner: 'CEO 在做', due: md(0), dueKind: '复查', notes: [] },
    { id: 't8', code: 'PT-0008', pri: 'P1', title: '星沙湾夜场演出合作合同，等对方回签', dept: 'scenic', status: 'external', owner: '等外部', due: md(4), dueKind: '复查', notes: [] },
    { id: 't10', code: 'PT-0010', pri: 'P2', title: '跨境店补单、费用估算核查', dept: 'ecom', status: 'ceo', owner: 'CEO 在做', due: md(-1), dueKind: '复查', notes: [] },
    { id: 't12', code: 'PT-0012', pri: 'P2', title: '短视频副号选题复盘，决定是否恢复更新', dept: 'content', status: 'ceo', owner: 'CEO 在做', due: md(2), dueKind: '提交', notes: [] },
    { id: 't9', code: 'PT-0009', pri: 'P2', title: '知识提案：各店利润算法', dept: 'ops', status: 'done', owner: '已通过 · 写进知识库了', due: md(-2), dueKind: '到期', notes: [],
      kind: 'proposal', prop: { title: '各店利润算法', body: PROFIT }, at: ago(3), actAt: ago(2.4) },
    { id: 't11', code: 'PT-0011', pri: 'P2', title: '知识提案：现场上报截止时间', dept: 'ops', status: 'wait', owner: '等你拍板', due: md(2), dueKind: '到期',
      kind: 'proposal', prop: { title: '现场上报截止时间', body: '各点位当天的数最晚 21:30 报完；21:30 还没报的，第二天 CEO 第一轮巡视时提醒店长。' }, at: ago(0.5),
      notes: [{ by: '知识管家', to: '相关人员', text: '同意后写进知识库，所有 Agent 以后照这条做：\n各点位当天的数最晚 21:30 报完；21:30 还没报的，第二天 CEO 第一轮巡视时提醒店长。\n为什么：这周有 3 天晚报，日报只能用采集的数', t: '22:30', handled: true }] },
  ];
}

// 部门换过（开源→景区、投资→购物店）就加 1：老数据作废，按新部门重新生成
export const WORLD_VERSION = 4;

export function makeWorld(): World {
  const now = Date.now();
  let id = 0;
  const w: World = {
    v: WORLD_VERSION,
    company: { name: 'JUWON OS', founder: '示例创始人', initials: '创', model: 'claude-opus-5-5' },
    ceo: { rounds: 8, acts: 4, last: '07:28', following: 4, status: '巡视中', day: new Date().toDateString() },
    depts: makeDepts(),
    todos: seedTodos(),
    issues: [],
    subs: [],
    logs: initLogs.map(([role, text], i) => ({ id: ++id, t: hm(new Date(now - (initLogs.length - i) * 19 * 60000)), role, text })),
    knowledge: [
      { id: 'k1', at: ago(2.4), title: '各店利润算法', body: PROFIT, from: 'PT-0009' },
      { id: 'k2', at: new Date(now - 86400000).toISOString(), title: '内容更新节奏', body: '超过 3 天没发内容时由内容 Agent 提醒 CEO；短视频副号暂停更新，只做数据跟踪。' },
    ],
    runs: {},
    aiCount: 22,
    aiDay: new Date().toDateString(),
    seq: 100,
  };
  refreshKb(w);
  return w;
}
