// 模拟模式的"大模型"：没有 Claude 时用它，让整套流程照样能跑通（输出是按规则生成的，不是 AI 写的）
import type { LLM, LlmCall } from './types.ts';

const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

const issuePool: Record<string, { title: string; pri: 'P0' | 'P1' | 'P2' }[]> = {
  이커머스: [
    { title: '핸드메이드몰 매장 B에 환불 요청 1건, 전액 환불할지', pri: 'P1' },
    { title: '해외몰 매장 A에 별 3개 리뷰 1건, 답글 필요', pri: 'P2' },
    { title: '자사몰 매장 C 3일 연속 전환 0, 대표 이미지를 바꿀지', pri: 'P1' },
  ],
  콘텐츠: [
    { title: '숏폼 본계정에 브랜드 협업 제안(¥8,000), 받을지', pri: 'P0' },
    { title: '3일째 새 콘텐츠 없음, 오늘 「1인 회사의 하루」 게시 제안', pri: 'P2' },
  ],
  관광지: [
    { title: '눈꽃랜드 주말 방문객이 수용 한도에 근접, 사전 예약제로 바꿀지', pri: 'P1' },
    { title: '꽃바다골 이번 주 악평 5건이 관람차 대기에 집중, 한 대 더 운행할지', pri: 'P2' },
  ],
  비서: [{ title: '11/20 업계 대회 신청에 팀 구성이 필요, 신청할지', pri: 'P1' }],
  매장: [
    { title: '기념품점 가격이 불투명하다는 불만, 가격표를 통일할지', pri: 'P0' },
    { title: '찻집 홍차 재고가 5일분만 남음, 추가 입고할지', pri: 'P1' },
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
