// 7 个页签的内容
import { useState } from 'react';
import { ceoCount, Dept, runJob, runRound, TODAY, useStore, waitingCount } from './store';
import type { Template } from './engine/types';
import { dateKey, itemSeries, weekAxis } from './engine/util';
import { mergeLines, topLines } from './engine/staff';
import { isLow, SLOW_DAYS, stockView } from './engine/stock';
import { CEO_REPORT_TIMES } from './engine/schedule';
import { CompanyLog, JobTable, Schedule, SiteReports, SpotExtra, TodoList, todoFilters } from './Panels';
import { HBars, Icon, Kpi, LineChart, Roll, S, Updated, Waterfall, WeekBars } from './ui';
import OrgTree from './OrgTree';
import { Card } from './Expand';
import { useTc } from './theme';

const useTpl = (t: Template) => useStore((s) => s.depts.find((d) => d.template === t));
/** 今天这个部门各点位现场上报的数：合计、平均 */
function useToday(deptId: string) {
  const subs = useStore((s) => s.subs);
  const day = dateKey();
  const list = (subs ?? []).filter((x) => x.dept === deptId && x.day === day && !x.state);
  return {
    n: list.length,
    sum: (k: string) => list.reduce((a, x) => a + (x.nums[k] ?? 0), 0),
    avg: (k: string) => { const v = list.map((x) => x.nums[k]).filter((x): x is number => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; },
  };
}
/** 现场上报汇出来的两张卡：人均走势 + 货品 / 菜品排行。还没人报过就不显示（不拿演示数据凑） */
function SubsInsight({ d, linesKey, num, den, perLabel, linesLabel, color }: { d: Dept; linesKey: string; num: string; den: string; perLabel: string; linesLabel: string; color: string }) {
  const subs = useStore((s) => s.subs);
  const [by, setBy] = useState<'amt' | 'qty'>('amt');
  const { days, today } = weekAxis();
  const mine = (subs ?? []).filter((x) => x.dept === d.id && !x.state);
  const per = days.map((dd, i) => {
    if (i > today) return 0;
    const l = mine.filter((x) => x.day === dd.key);
    const a = l.reduce((t, x) => t + (x.nums[num] ?? 0), 0);
    const b = l.reduce((t, x) => t + (x.nums[den] ?? 0), 0);
    return b ? Math.round(a / b) : 0;
  });
  const week = mine.filter((x) => x.day >= days[7].key);
  const ls = mergeLines(week, linesKey);
  const top = by === 'amt' ? topLines(ls, 5) : [...ls].sort((a, b) => b.qty - a.qty).slice(0, 5);
  if (!per.some((v) => v) && !ls.length) return null;
  return (
    <div className="grid g2" style={{ marginTop: 14 }}>
      <Card><div className="panel-h">{perLabel}<span className="sub">按部门上报算 · 元 / 人</span></div>
        <S><LineChart series={per} color={color} height={150} /></S></Card>
      <Card><div className="panel-h">本周{linesLabel} Top 5<span className="sub">各店合计</span>
        <div className="seg right-btn">{([['amt', '按金额'], ['qty', '按销量']] as const).map(([k, l]) => <button key={k} className={by === k ? 'on' : ''} onClick={() => setBy(k)}>{l}</button>)}</div></div>
        {top.length ? <HBars labelW={150} rows={top.map((l) => ({ label: l.name, value: by === 'amt' ? l.amt : l.qty, color, right: by === 'amt' ? <S>{money(l.amt)}</S> : `${l.qty.toLocaleString('en-US')}` }))} />
          : <div className="note">这周还没人填{linesLabel}明细</div>}
      </Card>
    </div>
  );
}
/** 库存：每家有货品清单的店一张卡。快没了、卖得慢、盘点差异。没有清单就不显示 */
function StockInsight({ d }: { d: Dept }) {
  const w = useStore((s) => s);
  const shops = d.items.filter((it) => it.goods?.length);
  if (!shops.length) return null;
  return (
    <div className="grid g2" style={{ marginTop: 14 }}>
      {shops.map((it, i) => {
        const v = stockView(w, it);
        const low = v.filter(isLow).sort((a, b) => (a.stock ?? 0) - (b.stock ?? 0));
        const neg = v.filter((g) => (g.stock ?? 0) < 0);
        const slow = v.filter((g) => (g.stock ?? 0) > 0 && !g.sold7).sort((a, b) => b.value - a.value);
        const value = v.reduce((a, g) => a + g.value, 0);
        const counts = (it.moves ?? []).filter((m) => m.kind === 'count' && m.qty).slice(-6).reverse();
        const wait = it.stockReq?.length ?? 0;
        const c = storeColors[i % storeColors.length];
        return (
          <Card key={it.id}>
            <div className="panel-h"><i className="dot" style={{ background: c }} />{it.name}店 · 库存<span className="sub">每天上报卖了几件自动减</span></div>
            <div className="grid g4" style={{ gap: 8 }}>
              <Kpi c={c} l="货品" v={`${v.length} 件`} s={`有数的 ${v.filter((g) => g.stock != null).length} 件`} />
              <Kpi c={c} l="库存值" v={<S>{money(value)}</S>} s="库存 × 单价" sensitive />
              <Kpi c="#ff5468" l="快没了" v={`${low.length} 件`} s={neg.length ? `${neg.length} 件账上是负数` : '到提醒线的'} />
              <Kpi c="#ffb13d" l="卖得慢" v={`${slow.length} 件`} s={`${SLOW_DAYS} 天没卖、有库存`} />
            </div>
            {low.length > 0 && <><div className="panel-h" style={{ marginTop: 12 }}>快没了<span className="sub">库存 / 提醒线</span></div>
              <HBars labelW={150} rows={low.slice(0, 6).map((g) => ({ label: g.name, value: Math.max(0, g.stock ?? 0), color: '#ff5468', right: `${g.stock} / ${g.low}` }))} full={Math.max(1, ...low.slice(0, 6).map((g) => g.low ?? 1))} /></>}
            {slow.length > 0 && <><div className="panel-h" style={{ marginTop: 12 }}>卖得慢<span className="sub">按压着的钱排</span></div>
              <HBars labelW={150} rows={slow.slice(0, 5).map((g) => ({ label: g.name, value: g.value || g.stock || 0, color: '#ffb13d', right: <>{g.stock} 件{g.value ? <> · <S>{money(g.value)}</S></> : ''}</> }))} /></>}
            {counts.length > 0 && <><div className="panel-h" style={{ marginTop: 12 }}>最近的盘点差异</div>
              {counts.map((m, k) => <div className="note" key={k} style={{ margin: '2px 0' }}>{timeOf(m.at)} · {m.name} {m.qty > 0 ? '+' : ''}{m.qty} 件 → {m.to}（{m.by}）</div>)}</>}
            {wait > 0 && <div className="note">有 {wait} 张盘点 / 删货品的单等原始创始人批，在待办里</div>}
          </Card>
        );
      })}
    </div>
  );
}
const shopColors = ['#ff9b3d', '#ff5fa2', '#8b7bff', '#2fd48a', '#3aa0ff', '#ffc53d'];
const scenicColors = ['#5cc8ff', '#ff7eb6', '#ffb13d', '#38d27a'];
const money = (n: number) => (n >= 10000 ? `¥${(n / 10000).toFixed(1)}万` : `¥${Math.round(n).toLocaleString('en-US')}`);
const storeColors = ['#c98a4b', '#2fd4b4'];
const timeOf = (iso: string) => new Date(iso).toLocaleString('zh-CN', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
/** 把显示用的字符串转成数：'3,920' → 4745，'6.23万' → 84000，取不到就是 0（不会出现 NaN 把图画没） */
const numOf = (v: unknown) => {
  const s = String(v ?? '');
  const n = parseFloat(s.replace(/,/g, ''));
  if (!Number.isFinite(n)) return 0;
  return s.includes('万') ? n * 10000 : n;
};

function Head({ crumb, title, t }: { crumb: string; title: string; t?: string }) {
  return (
    <div className="page-head">
      <div><div className="crumb">{crumb}</div><div className="page-title">{title}</div></div>
      {t && <Updated t={t} />}
    </div>
  );
}

/** 部门最新一次 AI 日报（第 2 期：每次上岗由 Claude 写） */
export function AiReport({ d }: { d: Dept }) {
  const busy = useStore((s) => s.status.busy);
  const r = d.report;
  return (
    <Card className="report" style={{ ['--c' as string]: d.color, marginBottom: 14 }}>
      <div className="panel-h"><Icon name="spark" color={d.color} />{r?.by === 'sim' ? '日报（模拟）' : 'AI 日报'}
        <span className="sub">{r ? `${timeOf(r.at)} · ${r.by === 'claude' ? 'Claude（本机）' : r.by === 'claude.ai' ? 'Claude（在线）' : '模拟模式，接上 Claude 后由 AI 来写'}` : '还没有日报：到排班时间会自动写，也可以现在让它干一次'}</span>
        <button className="btn sm right-btn" disabled={!!busy} onClick={() => runJob(`dept.${d.id}`)}>{busy?.startsWith(d.role) ? '干活中…' : '现在上岗一次'}</button>
      </div>
      {r ? (
        <>
          <div className="report-sum">{r.summary}</div>
          {(r.highlights.length > 0 || r.issues.length > 0) && (
            <ul className="report-list">
              {r.highlights.map((h) => <li key={h}>{h}</li>)}
              {r.issues.map((x) => <li key={x.title}><span className={'pri ' + x.pri}>{x.pri}</span> 报给 CEO：{x.title}</li>)}
            </ul>
          )}
        </>
      ) : <div className="muted" style={{ fontSize: 12.5 }}>岗位说明：{d.duty}</div>}
    </Card>
  );
}

/* ================= 总览 ================= */
export function Overview({ onOpenTodos, onGo }: { onOpenTodos: () => void; onGo: (t: string) => void }) {
  return (
    <>
      <OrgTree onOpenTodos={onOpenTodos} onGo={onGo} />
      <div className="section-title">今天的排班<span className="sub">谁几点干什么，巡视也是排好的</span></div>
      <Schedule />
      <EcomSummary />
      <Effects />
      <OtherDepts />
      <div className="grid g2" style={{ marginTop: 14 }}>
        <Card>
          <div className="panel-h">待办<span className="sub">等你拍板的事，CEO 在做的事</span><span className="right" style={{ cursor: 'pointer', color: 'var(--orange)' }} onClick={onOpenTodos}>全部 →</span></div>
          <TodoList limit={6} />
        </Card>
        <CompanyLog height={470} />
      </div>
    </>
  );
}

/** 第 3 期：你新加的、用通用样式的部门，在总览下面各给一张卡 */
function OtherDepts() {
  const all = useStore((s) => s.depts);
  const depts = all.filter((d) => d.template === 'generic' && d.tabName);
  if (!depts.length) return null;
  return (
    <>
      <div className="section-title">其他部门<span className="sub">本周到今天</span></div>
      <div className="grid g3">{depts.map((d) => <GenericCard key={d.id} d={d} />)}</div>
    </>
  );
}

function GenericCard({ d }: { d: Dept }) {
  return (
    <Card>
      <div className="panel-h"><Icon name={d.icon} color={d.color} />{d.name}<span className="right">上次 {d.last}</span></div>
      <div><span className="big"><S on={!!d.sensitive}><Roll>{d.big}</Roll></S></span> <span className="muted" style={{ fontSize: 12 }}>{d.bigLabel}</span></div>
      <div style={{ marginTop: 10 }}><S on={!!d.sensitive}><WeekBars series={d.items.map(itemSeries)} colors={d.items.map((_, i) => i ? shopColors[i % shopColors.length] : d.color)} height={140} /></S></div>
      {d.report && <div className="note">{d.report.summary}</div>}
    </Card>
  );
}

function EcomSummary() {
  const d = useTpl('ecom');
  if (!d) return null;
  return (
    <>
      <div className="section-title">电商经营<span className="sub">本周到今天 · 四家店</span></div>
      <div className="grid g4">
        <Kpi c="#ff9b3d" l="本周销售" v="$412.50" s="上周全周 $268.30" sensitive />
        <Kpi c="#2fd48a" l="本周毛利" v="$51.20" s="총이익률 12% · 해외몰만 계산 가능" sensitive />
        <Kpi c="#3aa0ff" l="订单 · 件数" v="13건 · 16개" s="핸드메이드몰 11건" />
        <Kpi c="#8b7bff" l="위탁 생산 발송" v="4건" s="평균 3.2일 만에 발송" />
      </div>
      <div className="grid g2" style={{ marginTop: 14 }}>
        <Card>
          <div className="panel-h">各店每日销售<span className="sub">美元 · 每天 08:00 快照相减</span></div>
          <Legend items={d.items.map((it, i) => [`${it.name} ${it.sub}`, shopColors[i]])} />
          <S><WeekBars series={d.items.map((it) => it.series)} colors={shopColors} height={170} /></S>
        </Card>
        <Card>
          <div className="panel-h">店铺 A 本周一单赚多少<span className="sub">下单金额 → 平台费 → 成本 → 毛利</span></div>
          <S><Waterfall steps={[{ label: '下单金额', value: 96.4, kind: 'total' }, { label: '平台费', sub: '佣金+物流', value: 14.2, kind: 'minus' }, { label: '위탁 생산 원가', sub: '按 50% 估', value: 31, kind: 'minus' }, { label: '毛利', value: 51.2, kind: 'result' }]} /></S>
          <div className="note">매장 B(핸드메이드몰)는 수수료를 권한을 받아야 읽을 수 있어 총이익을 아직 계산하지 못합니다. 매장 C, D는 막 열어 이번 주 주문이 없습니다.</div>
        </Card>
      </div>
    </>
  );
}

function Effects() {
  const o = useTpl('scenic');
  const c = useTpl('content');
  const ai = useStore((s) => s.aiCount);
  const aiSeries = [[0, 0, 0, 0, 0, 0, 0, 14, 18, 21, 19, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 4, 6, 3, 5, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 6, 9, 7, 8, 0, 0, 0]];
  aiSeries.forEach((s) => { s[TODAY] = 0; });
  aiSeries[0][TODAY] = Math.round(ai * 0.55); aiSeries[1][TODAY] = Math.round(ai * 0.2); aiSeries[2][TODAY] = ai - aiSeries[0][TODAY] - aiSeries[1][TODAY];
  return (
    <>
      <div className="section-title">经营效果<span className="sub">本周到今天</span></div>
      <div className="grid g3">
        {c && <Card>
          <div className="panel-h">内容<Updated t="08:16" /></div>
          <div><span className="big"><Roll>95,048</Roll></span> <span className="muted" style={{ fontSize: 12 }}>粉丝 · 本周 <b className="up">+80</b></span></div>
          <div className="dim" style={{ fontSize: 11, margin: '4px 0 12px' }}>本周新增播放 / 阅读 / 曝光 11,450</div>
          <HBars rows={[['숏폼 본계정', 10872, '+74', 'up'], ['롱폼 채널', 383, '+7', 'up'], ['해외 계정', 178, '−3', 'down'], ['라이브 계정', 137, '+1', 'up'], ['블로그', 53, '+1', 'up']].map(([l, v, dl, tone], i) => ({
            label: l as string, value: v as number, color: ['#3aa0ff', '#ff5fa2', '#c3cedd', '#ffb13d', '#2fd48a'][i], right: <span>{(v as number).toLocaleString()} <span className={tone as string}>{dl} 粉</span></span>,
          }))} />
          <div className="note">합계는 계정 6개 전체입니다. 숏폼 부계정은 이번 주 변화가 없습니다. 하루 3번 수집하고 스냅숏 차이로 증가분을 계산합니다.</div>
        </Card>}
        {o && <Card>
          <div className="panel-h">景区<Updated t={o.last} /></div>
          <div><span className="big"><Roll>38,620</Roll></span> <span className="muted" style={{ fontSize: 12 }}>游客 · 本周 · 上周全周 52,410</span></div>
          <Legend items={o.items.map((it, i) => [it.name, scenicColors[i % scenicColors.length]])} />
          <WeekBars series={o.items.map(itemSeries)} colors={scenicColors} height={150} />
          <div className="note">每天 09 / 13 / 18 点巡园三次，按入园闸机计数；今天 4 个景区合计入园 5,106 人。</div>
        </Card>}
        <Card>
          <div className="panel-h">AI 工作量<span className="sub">今天到现在</span></div>
          <div><span className="big"><Roll>{ai}</Roll></span> <span className="muted" style={{ fontSize: 12 }}>次 · 今天</span></div>
          <Legend items={[['巡视 / 采集', '#36c6ff'], ['CEO 出手', '#ff6a2c'], ['日报 / 沉淀', '#9b7bff']]} />
          <WeekBars series={aiSeries} colors={['#36c6ff', '#ff6a2c', '#9b7bff']} height={150} />
        </Card>
      </div>
    </>
  );
}

function Legend({ items }: { items: [string, string][] }) {
  return <div className="legend">{items.map(([l, c]) => <span key={l} style={{ ['--lc' as string]: c }}><i className="dot" style={{ background: c, boxShadow: 'none' }} />{l}</span>)}</div>;
}

/** 上周 vs 本周的对比图：默认是全部合计（按子项堆叠）；上面一排按钮点一下只看那一家的数，再点「全部」回来。
 *  按钮本身就是图例（带颜色点，放大后字和图例一样加粗上色），不再另起一排图例 */
function ItemBars({ names, series, colors, height = 190, hide }: { names: string[]; series: number[][]; colors: string[]; height?: number; hide?: boolean }) {
  const [pick, setPick] = useState(-1);
  const k = pick < names.length ? pick : -1;
  const col = (i: number) => colors[i % colors.length];
  return (
    <>
      <div className="seg sm item-pick">
        <button className={k < 0 ? 'on' : ''} onClick={() => setPick(-1)}>全部</button>
        {names.map((n, i) => <button key={n + i} className={k === i ? 'on' : ''} style={{ ['--lc' as string]: col(i) }} onClick={() => setPick(i)}><i className="dot" style={{ background: col(i), boxShadow: 'none' }} />{n}</button>)}
      </div>
      {/* key 跟着选中的那家变：每次切换图都重新挂上，柱子和数字重新长、重新滚一遍 */}
      <S on={!!hide}><WeekBars key={k} series={k < 0 ? series : series[k]} colors={k < 0 ? colors : col(k)} height={height} /></S>
    </>
  );
}

/* ================= 电商 ================= */
export function Ecom({ d }: { d: Dept }) {
  return (
    <>
      <Head crumb="总览 / 电商" title={d.tabName ?? '电商'} t={d.last} />
      <AiReport d={d} />
      <div className="grid g4">
        <Kpi c="#ff9b3d" l="本周销售" v="$412.50" s="上周全周 $268.30" sensitive />
        <Kpi c="#2fd48a" l="本周毛利" v="$51.20" s="毛利率 12%" sensitive />
        <Kpi c="#3aa0ff" l="本周订单" v="13 单" s="16 件" />
        <Kpi c="#8b7bff" l="위탁 생산 발송" v="4건" s="10/21부터" />
      </div>
      <Card style={{ marginTop: 14 }}>
        <div className="panel-h">各店每日销售<span className="sub">本周 vs 上周</span></div>
        <ItemBars names={d.items.map((it) => `${it.name} ${it.sub}`)} series={d.items.map((it) => it.series)} colors={shopColors} hide />
      </Card>
      {d.items.slice(0, 2).map((it, i) => (
        <div key={it.id}>
          <div className="section-title">{it.name} · {it.sub}<span className="sub">{it.note}</span></div>
          <div className="grid g2">
            <Card>
              <div className="panel-h">{i === 0 ? '本周一单赚多少' : '每天销售'}</div>
              {i === 0
                ? <S><Waterfall steps={[{ label: '下单金额', value: 96.4, kind: 'total' }, { label: '平台费', value: 14.2, kind: 'minus' }, { label: '위탁 생산 원가', value: 31, kind: 'minus' }, { label: '毛利', value: 51.2, kind: 'result' }]} /></S>
                : <S><WeekBars series={it.series} colors={shopColors[i]} height={170} /></S>}
              <div className="grid g4" style={{ marginTop: 10 }}>{it.metrics.map(([l, v, s2]) => <Kpi key={l} c={shopColors[i]} l={l} v={v} s={s2} sensitive={it.sensitive} />)}</div>
            </Card>
            <Card>
              <div className="panel-h">{i === 0 ? '访问趋势' : '每天新增浏览和收藏'}<span className="sub">08:00 快照相减</span></div>
              {i === 0 ? <LineChart series={it.series.map((v) => v * 9 + 40)} color="#ff9b3d" height={170} /> : <WeekBars series={it.series.map((v) => v * 9)} colors="#ff7eb6" height={150} />}
              {i === 1 && <HBars rows={[{ label: '收藏 1', value: 4, color: '#ff5fa2' }, { label: '收藏 2', value: 1, color: '#ff5fa2' }, { label: '收藏 3', value: 2, color: '#ff5fa2' }]} />}
            </Card>
          </div>
        </div>
      ))}
      <div className="section-title">两家新店<span className="sub">자사몰을 막 열어 방문이 아직 적습니다</span></div>
      <div className="grid g2">
        {d.items.slice(2).map((it, i) => (
          <Card key={it.id}>
            <div className="panel-h"><i className="dot" style={{ background: shopColors[i + 2] }} />{it.name} · {it.sub}<span className="right">本周 <S>{it.value}</S></span></div>
            <HBars rows={[{ label: '访问', value: numOf(it.metrics[1]?.[1]), color: shopColors[i + 2] }]} />
            <LineChart series={it.series.map((v, k) => v * 7 + (k % 3) * 6 + 4)} color={shopColors[i + 2]} height={130} />
            <div className="note">{it.note}</div>
          </Card>
        ))}
      </div>
    </>
  );
}

/* ================= 内容 ================= */
export function Content({ d }: { d: Dept }) {
  const tc = useTc();
  const colors = ['#3aa0ff', '#7cc4ff', '#ffb13d', '#ff5fa2', '#2fd48a', '#c3cedd'];
  return (
    <>
      <Head crumb="总览 / 内容" title={d.tabName ?? '内容'} t={d.last} />
      <AiReport d={d} />
      <div className="grid g4">
        <Kpi c="#3aa0ff" l="粉丝合计（6 个号）" v="95,048" s="10 月起累计" />
        <Kpi c="#2fd48a" l="本周新增粉丝" v="+80" s="上周全周 +62" />
        <Kpi c="#ff6a2c" l="本周新增播放 / 阅读 / 曝光" v="11,450" s="숏폼 본계정이 95%" />
        <Kpi c={tc('#8592a8', '#8A8F9C')} l="本周新发" v="0 条" s="3 天没发了" />
      </div>
      <Card style={{ marginTop: 14 }}>
        <div className="panel-h">每天新增播放 / 阅读 / 曝光<span className="sub">按账号堆叠</span></div>
        <ItemBars names={d.items.map((it) => it.name)} series={d.items.map((it) => it.series)} colors={colors} />
      </Card>
      <div className="grid g2" style={{ marginTop: 14 }}>
        <Card><div className="panel-h">粉丝构成</div>
          <HBars rows={d.items.map((it, i) => ({ label: it.name, value: numOf(it.value), color: colors[i], right: it.value }))} /></Card>
        <Card><div className="panel-h">本周新增粉丝</div>
          <HBars rows={[['숏폼 본계정', 74], ['롱폼 채널', 7], ['라이브 계정', 1], ['블로그', 1], ['숏폼 부계정', 0], ['해외 계정', -3]].map(([l, v], i) => ({ label: l as string, value: Math.abs(v as number), color: (v as number) < 0 ? '#ff5468' : colors[i], right: <span className={(v as number) < 0 ? 'down' : 'up'}>{(v as number) > 0 ? '+' : ''}{v}</span> }))} /></Card>
      </div>
      <div className="section-title">各账号</div>
      <div className="grid g3">
        {d.items.map((it, i) => (
          <Card key={it.id}>
            <div className="panel-h"><i className="dot" style={{ background: colors[i] }} />{it.name}<span className="right">{it.metrics[0]?.[2]}</span></div>
            <div className="big" style={{ fontSize: 24 }}><Roll>{it.metrics[0]?.[1] ?? it.value}</Roll></div>
            <div className="grid g3 kv" style={{ margin: '8px 0', gap: 8 }}>{it.metrics.slice(1).map(([l, v]) => <div key={l}><div className="dim" style={{ fontSize: 10 }}>{l}</div><div className="mono" style={{ fontSize: 13 }}>{v}</div></div>)}</div>
            <WeekBars series={it.series} colors={colors[i]} height={110} />
          </Card>
        ))}
      </div>
    </>
  );
}

/* ================= 景区 ================= */
export function Scenic({ d }: { d: Dept }) {
  const t = useToday(d.id);
  // 今天的人数 ÷ 承载上限：到 85% 景区 Agent 会报 CEO。
  // 每个要上报的板块只要有人数（入园、就餐……）就单独一行；별모래만这种分板块的，景区、餐厅各一行。
  // 承载上限＝设置里填的「最多接待人数」；没填就看那一项的小字（「承载 6,000」）；都没有的只显示人数，不算百分比
  const load = d.items.flatMap((it, i) => {
    const secs = it.parts?.length
      ? it.parts.map((p, k) => ({ label: `${it.name} · ${p.name}`, metrics: p.metrics, setCap: p.cap, color: k === 0 ? scenicColors[i % scenicColors.length] : '#ff9b3d' }))
      : [{ label: it.name, metrics: it.metrics, setCap: it.cap, color: scenicColors[i % scenicColors.length] }];
    return secs.flatMap((s) => {
      const m = s.metrics.slice(1).find(([l, v]) => /入园|就餐|进店|人数/.test(l) || /人$/.test(String(v).trim()));
      if (!m) return [];
      const now = numOf(m[1]);
      const capTxt = /承载/.test(String(m[2] ?? '')) ? String(m[2]).replace('承载', '').trim() : '';
      const cap = s.setCap || (capTxt ? numOf(capTxt) : 0); // 设置里填的最多接待人数优先
      return [{ ...s, what: m[0].replace(/^今日|^今天/, ''), now, cap, pct: cap ? Math.round((now / cap) * 100) : null }];
    });
  });
  return (
    <>
      <Head crumb="总览 / 景区" title={d.tabName ?? '景区'} t={d.last} />
      <AiReport d={d} />
      <SiteReports dept={d} />
      <div className="grid g4" style={{ marginTop: 14 }}>
        <Kpi c="#38d27a" l={`本周游客（${d.items.length} 个景区）`} v={d.big} s="上周全周 52,410" />
        <Kpi c="#5cc8ff" l="今日入园" v={t.n ? t.sum('visitors').toLocaleString('en-US') : '5,106'} s={t.n ? `今天 ${t.n}/${d.items.length} 个景区已上报` : '눈꽃랜드가 43%'} />
        <Kpi c="#ffb13d" l={t.n ? '今日门票收入' : '本周门票收入'} v={t.n ? money(t.sum('ticket')) : '¥186.4万'} s={t.n ? `二次消费 ${money(t.sum('extra'))}` : '二次消费另计 ¥42.7万'} sensitive />
        <Kpi c="#ff7eb6" l="平均评分" v={t.avg('score') != null ? t.avg('score')!.toFixed(1) : '4.6'} s={t.n ? `今天上报 · 差评 ${t.sum('bad')} 条` : '本周差评 12 条'} />
      </div>
      <div className="grid g2" style={{ marginTop: 14 }}>
        <Card><div className="panel-h">每天游客<span className="sub">上周 vs 本周 · 点景区名只看那一家</span></div>
          <ItemBars names={d.items.map((it) => it.name)} series={d.items.map(itemSeries)} colors={scenicColors} /></Card>
        <Card><div className="panel-h">今天的承载率<span className="sub">今天的人数 ÷ 承载上限，到 85% 报 CEO</span></div>
          <HBars full={100} labelW={104} rows={load.map(({ label, color, what, now, cap, pct }) => ({ label, value: pct ?? 0, color: pct != null && pct >= 85 ? '#ff5468' : color,
            right: pct != null
              ? <span>{now.toLocaleString()} / {cap.toLocaleString()} <span className={pct >= 85 ? 'down' : 'muted'}>{pct}%</span></span>
              : <span>{now.toLocaleString()} 人 <span className="muted">{what} · 设置里还没填最多接待人数</span></span> }))} />
          <div className="note">토요일 눈꽃랜드 예상 방문객이 85%를 넘어, 개찰구 2곳 추가를 CEO에게 보고했습니다(PT-0002).</div></Card>
      </div>
      <div className="section-title">各景区<span className="sub">별모래만은 관광지와 레스토랑 두 구역을 따로 표시</span></div>
      <div className="grid g3">
        {d.items.map((it, i) => !it.parts?.length && (
          <Card key={it.id}>
            <div className="panel-h"><i className="dot" style={{ background: scenicColors[i % scenicColors.length] }} />{it.name}<span className="right">{it.sub}</span></div>
            <div className="big" style={{ fontSize: 24 }}><Roll>{it.metrics[0]?.[1] ?? it.value}</Roll> <span className="muted" style={{ fontSize: 12, fontWeight: 400 }}>本周游客 · {it.metrics[0]?.[2]}</span></div>
            <div className="grid g3 kv" style={{ margin: '8px 0', gap: 8 }}>{it.metrics.slice(1).map(([l, v, s2]) => <div key={l}><div className="dim" style={{ fontSize: 10 }}>{l}</div><div className="mono" style={{ fontSize: 13 }}><S on={l === '门票'}>{v}</S></div>{s2 && <div className="dim" style={{ fontSize: 10 }}>{s2}</div>}</div>)}</div>
            <WeekBars series={it.series} colors={scenicColors[i % scenicColors.length]} height={110} />
            <SpotExtra d={d} itemId={it.id} />
            <div className="note">{it.note}</div>
          </Card>
        ))}
      </div>
      {d.items.map((it, i) => !!it.parts?.length && (
        <Card key={it.id} style={{ marginTop: 14 }}>
          <div className="panel-h"><i className="dot" style={{ background: scenicColors[i % scenicColors.length] }} />{it.name}
            <span className="right">{it.sub}</span></div>
          <div className="grid g2">
            {it.parts.map((p, k) => {
              const c = k === 0 ? scenicColors[i % scenicColors.length] : '#ff9b3d';
              return (
                <div key={p.name} className="part-block" style={{ borderTop: `2px solid ${c}`, paddingTop: 10 }}>
                  <div style={{ fontWeight: 600, marginBottom: 6 }}><i className="dot" style={{ background: c, marginRight: 6 }} />{p.name}</div>
                  <div className="grid g4 kv" style={{ gap: 8, marginBottom: 8 }}>{p.metrics.map(([l, v, s2]) => <div key={l}><div className="dim" style={{ fontSize: 10 }}>{l}</div><div className="mono" style={{ fontSize: 14 }}><S on={!!p.sensitive || l === '门票'}>{v}</S></div>{s2 && <div className="dim" style={{ fontSize: 10 }}>{s2}</div>}</div>)}</div>
                  <WeekBars series={p.series} colors={c} height={110} />
                  <SpotExtra d={d} itemId={it.id} section={p.name} />
                  <div className="note">{p.note}</div>
                </div>
              );
            })}
          </div>
        </Card>
      ))}
      <SubsInsight d={d} linesKey="r_lines" num="revenue" den="visitors" perLabel="每天人均营业额（景区）" linesLabel="菜品" color="#ff9b3d" />
    </>
  );
}

/* ================= 购物店 ================= */
export function Shop({ d }: { d: Dept }) {
  const t = useToday(d.id);
  const hot: [string, number][][] = [
    [['녹차', 46], ['홍차', 28], ['다기', 17], ['다과', 9]],
    [['엽서', 41], ['냉장고 자석', 33], ['에코백', 16], ['다이어리', 10]],
  ];
  return (
    <>
      <Head crumb="总览 / 购物店" title={d.tabName ?? '购物店'} t={d.last} />
      <AiReport d={d} />
      <SiteReports dept={d} />
      <div className="grid g4" style={{ marginTop: 14 }}>
        <Kpi c="#ff5468" l={`本周销售（${d.items.length} 家店）`} v={d.big} s="上周全周 ¥41.2万" sensitive />
        <Kpi c="#3aa0ff" l={t.n ? '今日进店' : '进店人数'} v={t.n ? t.sum('visits').toLocaleString('en-US') : '3,412'} s={t.n ? `今天 ${t.n}/${d.items.length} 家店已上报 · 成交 ${t.sum('orders')} 单` : '단체 86팀'} />
        <Kpi c="#2fd48a" l={t.n ? '今日成交率' : '成交率'} v={t.n && t.sum('visits') ? `${((t.sum('orders') / t.sum('visits')) * 100).toFixed(1)}%` : '18.6%'} s={t.n ? `今天 ${t.sum('orders')} 单 / 进店 ${t.sum('visits')} 人` : '635건'} />
        <Kpi c="#ffb13d" l={t.n ? '今日客单价' : '客单价'} v={t.n && t.sum('orders') ? money(Math.round(t.sum('sales') / t.sum('orders'))) : '¥450'} s={t.n ? `今天销售 ${money(t.sum('sales'))}` : '찻집 ¥473 · 기념품점 ¥434'} sensitive />
      </div>
      <div className="grid g2" style={{ marginTop: 14 }}>
        <Card><div className="panel-h">两家店每天销售<span className="sub">元 · 按店堆叠</span></div>
          <ItemBars names={d.items.map((it) => it.name)} series={d.items.map(itemSeries)} colors={storeColors} hide /></Card>
        <Card><div className="panel-h">一单赚多少<span className="sub">客单价 → 进货成本 → 返点 → 毛利</span></div>
          <S><Waterfall steps={[{ label: '客单价', value: 450, kind: 'total' }, { label: '进货成本', value: 180, kind: 'minus' }, { label: '旅行社返点', sub: '约 30%', value: 135, kind: 'minus' }, { label: '毛利', value: 135, kind: 'result' }]} cur="¥" /></S>
          <div className="note">리베이트는 단체 정산서로 대조하고, 맞지 않으면 매장 Agent가 CEO에게 보고합니다.</div></Card>
      </div>
      <div className="grid g2" style={{ marginTop: 14 }}>
        {d.items.map((it, i) => (
          <Card key={it.id}>
            <div className="panel-h"><i className="dot" style={{ background: storeColors[i % storeColors.length] }} />{it.name}店<span className="right">本周 <S on={!!it.sensitive}>{it.value}</S></span></div>
            <div className="grid g4" style={{ gap: 8 }}>{it.metrics.map(([l, v, s2]) => <Kpi key={l} c={storeColors[i % storeColors.length]} l={l} v={v} s={s2} sensitive={!!it.sensitive && (l === '本周销售' || l === '客单价')} />)}</div>
            <div className="panel-h" style={{ marginTop: 12 }}>热销品类<span className="sub">占本周销售</span></div>
            <HBars rows={(hot[i] ?? []).map(([l, v]) => ({ label: l, value: v, color: storeColors[i % storeColors.length], right: `${v}%` }))} />
            <SpotExtra d={d} itemId={it.id} />
            <div className="note">{it.note}</div>
          </Card>
        ))}
      </div>
      <SubsInsight d={d} linesKey="lines" num="sales" den="visits" perLabel="每天人均营业额" linesLabel="货品" color="#ff5fa2" />
      <StockInsight d={d} />
      <Card style={{ marginTop: 14 }}>
        <div className="panel-h">本周成交漏斗<span className="sub">两家店合计</span></div>
        <HBars rows={[{ label: '进店', value: 3412, color: '#3aa0ff', right: '3,412 人' }, { label: '咨询 / 试戴', value: 1286, color: '#8b7bff', right: '1,286 人' }, { label: '成交', value: 635, color: '#2fd48a', right: '635 单 · 18.6%' }]} />
      </Card>
    </>
  );
}

/* ================= AI 工作 ================= */
export function AIWork() {
  const s = useStore((x) => x);
  return (
    <>
      <Head crumb="CEO · 各岗位 · 排班表" title="AI 在干什么" t="实时" />
      <div className="grid g6">
        <Kpi c="#36c6ff" l="今天巡视" v={`${s.ceo.rounds} 轮`} s="每小时一次" />
        <Kpi c="#ff6a2c" l="今天出手" v={`${s.ceo.acts} 次`} s="派活、改正文、催数据" />
        <Kpi c="#38d27a" l="Agent 在岗" v={`${s.depts.length + 1}/${s.depts.length + 1}`} s="全部正常" />
        <Kpi c="#9b7bff" l="今天调用 AI" v={`${s.aiCount} 次`} s="所有岗位合计" />
        <Kpi c="#ffc53d" l="等你拍板" v={`${waitingCount(s)} 件`} s="CEO 定不了的" />
        <Kpi c="#3aa0ff" l="CEO 在做" v={`${ceoCount(s)} 件`} s="跨部门问题" />
      </div>
      <Card style={{ marginTop: 14 }}>
        <div className="panel-h">每天工作量<span className="sub">按岗位堆叠</span></div>
        <Legend items={s.depts.map((d) => [d.name, d.color] as [string, string]).concat([['CEO', '#36c6ff']])} />
        <WeekBars series={[...s.depts.map((d: Dept, k) => d.series.map((v, i) => (i < 7 || !v ? 0 : 2 + ((i + k) % 4)))), [0, 0, 0, 0, 0, 0, 0, 9, 11, 10, 9, 0, 0, 0].map((v, i) => (i === TODAY ? s.ceo.rounds + s.ceo.acts : v))]}
          colors={[...s.depts.map((d) => d.color), '#36c6ff']} height={180} />
      </Card>
      <div className="grid g2" style={{ marginTop: 14 }}>
        <Card>
          <div className="panel-h"><Icon name="spark" color="#36c6ff" />CEO 最近一次汇报<span className="sub">每天 {CEO_REPORT_TIMES.join(' / ')}</span>
            <button className="btn sm right-btn" disabled={!!s.status.busy} onClick={() => runRound()}>{s.status.busy ? '干活中…' : '让 AI 跑一轮'}</button></div>
          <div className="report-sum">{s.ceo.lastReport ?? '还没有汇报。到点会自动汇报，也可以在下面的定时任务里点"立即运行"。'}</div>
          <div className="note">跑一轮＝各部门马上上岗一次、交日报，然后 CEO 巡视、处理部门报上来的问题和你的拍板。</div>
        </Card>
        <Card>
          <div className="panel-h"><Icon name="db" color="#9b7bff" />知识库<span className="sub">知识管家每晚沉淀 · 所有 Agent 干活前都会读</span></div>
          <div className="kb">
            {s.knowledge.length ? [...s.knowledge].reverse().slice(0, 6).map((k) => (
              <div className="kb-row" key={k.id}><b>{k.title}{k.from && <span className="chip" style={{ marginLeft: 6, fontWeight: 400 }}>提案通过 · {k.from}</span>}</b><span className="dim mono">{timeOf(k.at)}</span><div className="muted">{k.body}</div></div>
            )) : <div className="muted">还没有知识卡。</div>}
          </div>
        </Card>
      </div>
      <div style={{ marginTop: 14 }}><Schedule /></div>
      <div style={{ marginTop: 14 }}><JobTable /></div>
      <div style={{ marginTop: 14 }}><CompanyLog height={420} /></div>
    </>
  );
}

/* ================= 通用部门页（第 3 期新加的部门用这个） ================= */
export function GenericDept({ d }: { d: Dept }) {
  return (
    <>
      <Head crumb={`总览 / ${d.name}`} title={d.tabName ?? d.name} t={d.last} />
      <AiReport d={d} />
      <div className="grid g4">
        <Kpi c={d.color} l={d.bigLabel} v={d.big} s={`上次 ${d.last} → 下次 ${d.next}`} sensitive={d.sensitive} />
        {d.metrics.slice(0, 3).map(([l, v, sub]) => <Kpi key={l} c={d.color} l={l} v={v} s={sub} sensitive={d.sensitive} />)}
      </div>
      <Card style={{ marginTop: 14 }}>
        <div className="panel-h">每天的数<span className="sub">按子项堆叠 · 上周 vs 本周</span></div>
        <ItemBars names={d.items.map((it) => it.name)} series={d.items.map(itemSeries)} colors={d.items.map((_, i) => (i ? shopColors[i % shopColors.length] : d.color))} hide={!!d.sensitive} />
      </Card>
      <div className="section-title">各子项</div>
      <div className="grid g3">
        {d.items.map((it, i) => (
          <Card key={it.id}>
            <div className="panel-h"><i className="dot" style={{ background: i ? shopColors[i % shopColors.length] : d.color }} />{it.name}<span className="right">{it.sub}</span></div>
            <div className="big" style={{ fontSize: 24 }}><S on={!!it.sensitive}><Roll>{it.value}</Roll></S> <span className={'muted ' + (it.deltaTone ?? '')} style={{ fontSize: 12, fontWeight: 400 }}>{it.delta}</span></div>
            <WeekBars series={itemSeries(it)} colors={i ? shopColors[i % shopColors.length] : d.color} height={110} />
            <div className="note">{it.note}</div>
          </Card>
        ))}
      </div>
    </>
  );
}

/* ================= 待办 ================= */
export function TodoPage() {
  const s = useStore((x) => x);
  const [f, setF] = useState('all');
  const wait = s.todos.filter((t) => t.status === 'wait');
  return (
    <>
      <Head crumb="经营待办" title="待办" />
      <div className="alert">等你拍板 <b>{wait.length}</b> 件{wait[0] ? `，最早 ${wait[0].due} 到期` : ''}；CEO 在做 <b>{ceoCount(s)}</b> 件；等外部 {s.todos.filter((t) => t.status === 'external').length} 件。</div>
      <Card>
        <div className="filters">{todoFilters.map(([k, l]) => <button key={k} className={f === k ? 'on' : ''} onClick={() => setF(k)}>{l} {k === 'all' ? s.todos.length : k === 'closed' ? s.todos.filter((t) => ['done', 'rejected', 'approved'].includes(t.status)).length : s.todos.filter((t) => t.status === k).length}</button>)}</div>
        <TodoList filter={f} />
      </Card>
    </>
  );
}
