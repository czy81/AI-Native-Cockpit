// 整个公司的数据结构。浏览器、本机后台、在线版共用这一份定义。
// 注意：engine 目录下的文件也会被 Node 直接运行，所以只用 `import type` 引类型、相对路径带 .ts 后缀。

export type DeptId = string;
export type IconName = 'bag' | 'screen' | 'branch' | 'trend' | 'db' | 'trophy' | 'spark' | 'mountain' | 'gem';
/** 分页样式：前四种是专属页面，generic 是通用页面 */
export type Template = 'ecom' | 'content' | 'scenic' | 'shop' | 'generic';
/** 部门的特殊职责：knowledge＝知识管家（每晚沉淀知识库） */
export type Special = 'knowledge' | 'none';

export type ConnectorType = 'mock' | 'manual' | 'github' | 'json';
export interface Connector {
  type: ConnectorType;
  repo?: string; // github: owner/name
  url?: string; // json: 网址
  path?: string; // json: 取哪个字段，如 data.total
}

export interface Item {
  id: string;
  name: string;
  sub: string;
  value: string; // 卡片上显示的数
  delta: string; // 右下角的小字（变化量）
  deltaTone?: 'up' | 'down' | 'muted';
  series: number[]; // 演示用 14 天数据（上周一~本周日）
  metrics: [string, string, string?][];
  note: string;
  sensitive?: boolean;
  connector: Connector;
  unit?: string; // $ ¥ ★ % 等，真实数据显示时用
  kind?: 'flow' | 'level'; // flow＝每天发生的量（销售额）；level＝累计值（星数、粉丝），图表画每天的增量
  points?: Record<string, number>; // 真实数据：日期 → 数值
  manual?: number | null; // 手动填写的最新值
  parts?: ItemPart[]; // 子项里面再分的板块（比如별모래만 = 景区 + 餐厅）
  extra?: CustomField[]; // 店长给这个点位加的上报项
  drops?: Record<string, FieldDrop>; // 上报项的删除：等批准 / 已删
  goods?: Goods[]; // 购物店的货品清单（带库存）
  moves?: StockMove[]; // 库存变动记录（进货、盘点、新增、删除；每天卖的从上报算）
  stockReq?: StockReq[]; // 等原始创始人批的盘点 / 删货品
  files?: FileRec[]; // 上传过的原文件（本机版存在 data/uploads）
  cap?: number; // 最多接待人数（景区、餐厅），在设置里填，「今天的承载率」用它。分板块的点位各板块自己填（ItemPart.cap）
}

/** 货品清单里的一件。stock＝null：还不知道有多少（只在销售单里见过） */
export interface Goods { name: string; stock: number | null; price?: number; low?: number; at: string; by: string; drop?: 'wait'; }
/** 库存变动：in＝进货，count＝盘点（qty 是差多少），new＝新加进清单，drop＝从清单删掉 */
export interface StockMove { at: string; kind: 'in' | 'count' | 'new' | 'drop'; name: string; qty: number; to: number | null; by: string; file?: string; }
/** 一张等批的单：count＝盘点差得多，drop＝删货品 */
export interface StockReq { id: string; todo: string; kind: 'count' | 'drop'; rows: { name: string; from: number | null; to: number | null }[]; by: string; at: string; file?: string; }
/** 上传过的原文件：use＝拿来做什么（货品清单 / 进货单 / 盘点表 / 销售单） */
export interface FileRec { id: string; name: string; size: number; at: string; by: string; use: string; kept: boolean; }

/** 上报项的类型：数字 / 文字 / 明细行（名称 + 数量 + 金额） */
export type FieldType = 'num' | 'text' | 'lines';
/** 店长自己加的上报项。加了不能改名改单位，要改就再加一项 */
export interface CustomField {
  key: string; // c 开头，全局唯一
  label: string;
  unit: string;
  type: FieldType;
  section?: string; // 分两段的点位（별모래만）：加在哪一段
  hint?: string;
  by: string; // 谁加的
  at: string; // ISO
}
/** 删一项：wait＝等原始创始人批，off＝已删（以前填的数留着） */
export interface FieldDrop { state: 'wait' | 'off'; by: string; at: string; why?: string; todo?: string; }
/** 明细的一行：货品 / 菜品 */
export interface Line { name: string; qty: number; amt: number; }

/** 子项里的一个板块：自己的指标、每天的数和说明 */
export interface ItemPart {
  name: string;
  metrics: [string, string, string?][];
  series: number[];
  note: string;
  sensitive?: boolean;
  cap?: number; // 这个板块最多接待多少人（景区、餐厅各自的）
}

export interface Report {
  at: string; // ISO 时间
  summary: string;
  highlights: string[];
  issues: { title: string; pri: Pri }[];
  by: LlmName;
}

export interface Dept {
  id: DeptId;
  name: string;
  role: string; // 日志里的短名：电商、内容……
  tabName?: string; // 顶部页签名，空＝不单独占页签
  template: Template;
  special?: Special;
  color: string;
  icon: IconName;
  big: string;
  bigLabel: string;
  last: string;
  next: string;
  down: string;
  up: string;
  items: Item[];
  series: number[];
  metrics: [string, string, string?][];
  note: string;
  issues?: string[];
  sensitive?: boolean;
  duty: string; // 岗位说明：告诉 AI 这个岗位干什么
  times: string[]; // 排班：每天几点干活
  report?: Report;
}

export type Pri = 'P0' | 'P1' | 'P2';
export type TodoStatus = 'wait' | 'ceo' | 'external' | 'approved' | 'rejected' | 'done';
export interface Note { by: string; to: 'AI' | '相关人员'; text: string; t: string; handled?: boolean; }
export interface Todo {
  id: string;
  code: string;
  pri: Pri;
  title: string;
  dept: DeptId;
  status: TodoStatus;
  owner: string;
  due: string; // MM/DD
  dueKind: '到期' | '复查' | '提交';
  notes: Note[];
  executed?: boolean; // 同意后 CEO 是否已经安排执行
  plan?: string; // CEO 给出的执行安排
  /** 特殊的待办：只有原始创始人能批，批了马上照办（不交给 CEO）。fieldDrop＝删上报项，late＝补报 / 改旧日子，stock＝盘点差得多 / 删货品 */
  kind?: 'fieldDrop' | 'late' | 'stock' | 'proposal';
  ref?: { dept: DeptId; item: string; key?: string; sub?: string };
  /** 知识提案（kind＝proposal）：同意后写进知识库的那张卡。哪位创始人都能批 */
  prop?: { title: string; body: string };
  at?: string; // 提出的时间 ISO（知识提案有，用来算平均多久批）
  actAt?: string; // 创始人最后一次拍板或加备注的时间 ISO（知识沉淀只取当天的）
}

/** 部门报给 CEO 的问题，CEO 巡视时处理 */
export interface Issue {
  id: string;
  dept: DeptId;
  title: string;
  pri: Pri;
  at: string;
  status: 'open' | 'dispatched' | 'escalated' | 'closed';
}

/** 现场负责人上报的一条：当天的数据 + 情况 + 要创始人拍板的事 */
export interface Submission {
  id: string;
  at: string; // 上报时间 ISO
  day: string; // 业务日期 2026-12-03
  dept: DeptId;
  item: string; // 点位（子项）id
  spot: string; // 点位名字，存一份，改名了也看得懂
  by: string; // 负责人
  nums: Record<string, number>; // 字段 key → 数值
  text: string; // 今天的情况
  ask?: { title: string; pri: Pri }; // 要创始人拍板的事
  todoCode?: string; // 生成的待办编号
  texts?: Record<string, string>; // 文字项（天气、停开项目……）
  lines?: Record<string, Line[]>; // 明细项（货品、菜品）
  state?: 'wait' | 'no'; // 补报 / 改旧日子：wait＝等原始创始人批，no＝被驳回。没有＝已生效
  late?: boolean; // 补报的（批准后生效），看板上标「补」
}
/** 员工页发上来的内容（id、时间、编号由后台补） */
export interface SubmitInput {
  dept: DeptId;
  item: string;
  by: string;
  nums: Record<string, number>;
  text: string;
  ask?: { title: string; pri: Pri };
  day?: string; // 业务日期，不填＝今天；前 7 天以内要批
  texts?: Record<string, string>;
  lines?: Record<string, Line[]>;
}

export interface LogLine { id: number; t: string; role: string; text: string; }
/** 知识卡。from＝从哪份知识提案通过来的（待办编号），没有＝知识管家直接沉淀的 */
export interface Knowledge { id: string; at: string; title: string; body: string; from?: string; }
/** 状态快照：每晚给全公司拍一张，第二天 CEO 巡视拿它当基线比 */
export interface Snap {
  at: string;
  ms: number; // 耗时
  wait: number; // 等创始人拍板
  doing: number; // CEO 在做
  open: number; // 部门报上来还没处理的问题
  depts: { id: DeptId; role: string; big: string }[]; // 各部门卡片上的大数字
  total: number; // 排了班的岗位数
  stale: string[]; // 超过一天没交日报的岗位
  days: string[]; // 最近 14 次跑过的日期（画图用）
}

export type LlmName = 'claude' | 'claude.ai' | 'sim';

export interface World {
  v: number;
  company: { name: string; founder: string; initials: string; model: string };
  ceo: { rounds: number; acts: number; last: string; following: number; status: string; lastReport?: string; day: string };
  depts: Dept[];
  todos: Todo[];
  issues: Issue[];
  logs: LogLine[];
  knowledge: Knowledge[];
  snap?: Snap; // 最近一次状态快照（老数据里没有）
  subs: Submission[]; // 现场上报（老数据里没有，读到时按空数组处理）
  runs: Record<string, string>; // 任务 key → 上次运行的 ISO 时间
  aiCount: number;
  aiDay: string;
  seq: number; // 编号计数（日志 id、待办编号）
}

export type JobKind = 'patrol' | 'ceoReport' | 'dept' | 'knowledge' | 'snapshot';
export interface Job { key: string; kind: JobKind; role: string; dept?: DeptId; task: string; times: string[]; every?: string; }

/** 调用大模型的统一入口：本机用 Claude API，在线版用 claude.ai，演示/没有 Key 时用模拟 */
export interface LlmCall {
  task: 'dept' | 'patrol' | 'followup' | 'report' | 'knowledge' | 'parse';
  prompt: string;
  schema: Record<string, unknown>;
  effort: 'low' | 'medium' | 'high';
  ctx: Record<string, unknown>; // 给模拟模式用的结构化上下文
}
export interface LLM { name: LlmName; call(c: LlmCall): Promise<unknown>; }
