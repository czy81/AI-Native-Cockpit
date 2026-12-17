// 模拟模式的"大模型"：没有 Claude 时用它，让整套流程照样能跑通（输出是按规则生成的，不是 AI 写的）
import type { LLM, LlmCall } from './types.ts';

const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

const issuePool: Record<string, { title: string; pri: 'P0' | 'P1' | 'P2' }[]> = {
  电商: [
    { title: '手作店 店铺 B 出现 1 笔退款申请，是否同意全额退款', pri: 'P1' },
    { title: '跨境店店铺 A 有 1 条 3 星差评需要回复', pri: 'P2' },
    { title: '独立站 店铺 C 连续 3 天 0 转化，要不要换主图', pri: 'P1' },
  ],
  内容: [
    { title: '短视频主号收到品牌合作邀约（报价 ¥8,000），是否接', pri: 'P0' },
    { title: '已经 3 天没发新内容，建议今天发「一人公司日常」', pri: 'P2' },
  ],
  景区: [
    { title: '雪境乐园周末客流接近承载上限，是否改成限流预约', pri: 'P1' },
    { title: '花海谷本周 5 条差评集中在观光车排队，要不要加开一班', pri: 'P2' },
  ],
  助理: [{ title: '11/20 的行业比赛报名需要组队，是否报名', pri: 'P1' }],
  购物店: [
    { title: '文创店有游客投诉价格不透明，是否统一明码标价', pri: 'P0' },
    { title: '茶叶店红茶库存只够 5 天，是否追加进货', pri: 'P1' },
  ],
};

type Ctx = Record<string, any>;

export const simLLM: LLM = {
  name: 'sim',
  async call(c: LlmCall) {
    await new Promise((r) => setTimeout(r, 300 + Math.random() * 500));
    const x = c.ctx as Ctx;
    if (c.task === 'dept') {
      const items = (x.items ?? []) as { name: string; value: string; delta: string }[];
      const head = items.slice(0, 2).map((i) => `${i.name} ${i.value}`).join('，');
      const pool = (issuePool[x.role] ?? []).filter((p) => !(x.openIssues ?? []).includes(p.title));
      const issues = pool.length && Math.random() < 0.3 ? [pick(pool)] : [];
      return {
        summary: `${head || '数据已采集'}，${(x.errors ?? []).length ? '有子项没采到数据' : '整体平稳'}`,
        highlights: items[0] ? [`${items[0].name}：${items[0].delta}`] : [],
        issues,
      };
    }
    if (c.task === 'patrol') {
      const issues = (x.issues ?? []) as { id: string; role: string; pri: string; title: string }[];
      return {
        note: issues.length ? `处理了 ${issues.length} 个问题` : '各岗位没变化',
        actions: issues.map((i) => (i.pri === 'P0'
          ? { issueId: i.id, kind: 'escalate', dept: i.role, text: i.title, pri: 'P0' }
          : { issueId: i.id, kind: 'dispatch', dept: i.role, text: `派给${i.role}：${i.title}`, pri: i.pri })),
      };
    }
    if (c.task === 'followup') {
      const items = (x.items ?? []) as { id: string; role: string; note?: string }[];
      return { items: items.map((i) => ({ todoId: i.id, dept: i.role, plan: i.note ? `按备注执行：${i.note}` : `交给${i.role}执行，明天复查结果` })) };
    }
    if (c.task === 'report') {
      return { text: `等你拍板 ${x.wait ?? 0} 件，CEO 在做 ${x.doing ?? 0} 件。${(x.highlights ?? [])[0] ?? '各部门数据正常。'}` };
    }
    if (c.task === 'knowledge') {
      const reports = (x.reports ?? []) as { role: string; summary: string }[];
      const decisions = (x.decisions ?? []) as string[];
      // 模拟：今天有拍板的话，提一份「把这类事的处理办法定成规则」的提案
      const proposals = decisions.length
        ? [{ title: `${decisions[0].split('：')[0].replace(/^\S+ /, '').slice(0, 10)}的做法`, body: `以后遇到同类情况照 ${decisions[0].split(' ')[0]} 的拍板办，不再每次报创始人。`, why: '今天同类的事又拍了一次板' }]
        : [];
      return { entries: reports.slice(0, 2).map((r) => ({ title: `${r.role}今日情况`, body: r.summary })), proposals };
    }
    return {};
  },
};
