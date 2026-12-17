// 초기 데이터: 예시 부서 6개. 매장 이름, 계정, 숫자는 모두 가상의 예시이며 "설정"에서 자신의 사업에 맞게 바꿀 수 있습니다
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

/** 별모래만: 관광지 안에 "관광지"와 "레스토랑" 두 구역이 있다. 카드의 숫자는 관광지 방문객, 레스토랑은 따로 기록 */
function bay(): Item {
  const scenic = series(900, 450);
  const metrics: Item['metrics'] = [['이번 주 방문객', '6,110', '지난주 전체 7,850'], ['오늘 입장', '754', '수용 5,000'], ['입장권', '¥18.7만', '평균 ¥60'], ['평점', '4.5', '악평 3건']];
  return it({
    id: 'bay', name: '별모래만', sub: '관광지 754 · 레스토랑 312명', value: '6,110', delta: '이번 주 방문객', series: scenic, metrics,
    note: '관광지와 레스토랑 두 구역으로 나뉩니다. 요 며칠 풍랑이 커서 해상 체험은 중단했고, 레스토랑은 실내 좌석이 모자라 대기가 30분을 넘습니다.',
    parts: [
      { name: '관광지', series: scenic, metrics, note: '해변 관광지. 요 며칠 풍랑이 커서 해상 체험은 중단하고 해변과 전망대만 운영합니다.' },
      { name: '레스토랑', series: series(9500, 4000), sensitive: true,
        metrics: [['이번 주 매출', '¥6.8만', '지난주 전체 ¥8.9만'], ['오늘 식사', '312명', '회전 2.4회'], ['객단가', '¥86', ''], ['평점', '4.3', '악평 2건']],
        note: '바다 전망 레스토랑. 해산물 세트가 가장 잘 팔립니다. 풍랑이 있는 날은 실내 좌석이 모자라 대기가 30분을 넘어, 임시 좌석 추가를 CEO에게 보고했습니다.' },
    ],
  });
}

export function makeDepts(): Dept[] {
  const { today } = weekAxis();
  return [
    {
      id: 'ecom', name: '이커머스 Agent', role: '이커머스', tabName: '이커머스', template: 'ecom', color: '#ff8a3d', icon: 'bag',
      big: '$413', bigLabel: '이번 주 매출', last: '08:05', next: '10:30', down: '업무 배분 4건', up: '일일 보고 08:05',
      times: ['08:05', '10:30', '16:30'],
      duty: '온라인 매장 네 곳(해외몰, 핸드메이드몰, 자사몰 두 곳)을 관리합니다. 근무할 때마다 주문·방문·찜 데이터를 가져와 이번 주 매출과 총이익을 계산하고, 환불·악평·품절·전환율 이상이 보이면 CEO에게 보고합니다. 신상품 등록, 가격 변경, 광고처럼 돈이 들거나 방향을 바꾸는 일은 직접 하지 말고 CEO에게 넘깁니다.',
      series: series(80, 90, 9), sensitive: true,
      metrics: [['이번 주 매출', '$412.50', '지난주 전체 $268.30'], ['주문 · 수량', '13건 · 16개'], ['이번 주 총이익', '$51.20', '총이익률 12%'], ['진행 중인 문제', '4건']],
      note: '매일 08:05 / 10:30 / 16:30에 네 매장의 주문과 방문을 가져옵니다. 신상품 등록·가격 변경처럼 돈이 들거나 방향을 바꾸는 일은 CEO를 거쳐 창업자가 결정합니다.',
      issues: ['PT-0007 핸드메이드몰 매장 B: 핸드메이드 신상품 3개 등록 대기', 'PT-0001 자사몰 매장 D: 무료 쇼핑 노출 시작 여부', 'PT-0010 해외몰 추가 주문·수수료 추정 확인'],
      items: [
        it({ id: 'amz', name: '해외몰', sub: '매장 A', value: '$96.40', delta: '이번 주', series: series(20, 30, 9), sensitive: true, unit: '$',
          metrics: [['이번 주 매출', '$96.40', '지난주 전체 $268.30'], ['이번 주 주문 수', '2', '2개'], ['이번 주 총이익', '$51.20', '총이익률 53%'], ['방문(최근 7일)', '752', '전환율 0.27%']],
          note: '주문 금액은 매일 08:00 스냅숏 차이로 계산합니다. 주문 금액 − 플랫폼 수수료 − 위탁 생산 원가(금액의 50%로 추정) ≈ 총이익, 매일 한 번 갱신합니다.' }),
        it({ id: 'etsy', name: '핸드메이드몰', sub: '매장 B', value: '$316.10', delta: '이번 주', series: series(60, 70, 10), sensitive: true, unit: '$',
          metrics: [['이번 주 매출', '$316.10', '지난주 전체 —'], ['이번 주 주문 수', '11', '14개'], ['어제 새 조회수', '2,121', '매일 08:00 스냅숏 차이'], ['찜 / 평점', '356 / 4.6', '누적 리뷰 124']],
          note: '새 매장이라 과거 데이터가 부족합니다. 수수료는 권한을 받아야 읽을 수 있어 총이익은 아직 계산하지 못합니다.' }),
        it({ id: 'shopc', name: '자사몰', sub: '매장 C', value: '$0.00', delta: '이번 주', series: series(1, 2, 11), sensitive: true, unit: '$',
          metrics: [['이번 주 매출', '$0.00'], ['방문', '94', '이번 주'], ['장바구니', '2'], ['신규 등록', '5', '개']],
          note: '막 연 매장이라 방문이 아직 적습니다. 하루 한 번 수집하고, 신상품을 올리면 표에 추가합니다.' }),
        it({ id: 'shopd', name: '자사몰', sub: '매장 D', value: '$0.00', delta: '이번 주', series: series(1, 2, 11), sensitive: true, unit: '$',
          metrics: [['이번 주 매출', '$0.00'], ['방문', '61', '이번 주'], ['장바구니', '0'], ['신규 등록', '3', '개']],
          note: '홈패브릭 매장. 무료 쇼핑 노출을 시작할지 창업자 결정을 기다립니다(PT-0001).' }),
      ],
    },
    {
      id: 'content', name: '콘텐츠 Agent', role: '콘텐츠', tabName: '콘텐츠', template: 'content', color: '#3aa0ff', icon: 'screen',
      big: '+1.15만', bigLabel: '이번 주 신규 도달', last: '08:16', next: '12:00', down: '하루 3회 수집', up: '보고 08:16',
      times: ['08:16', '12:00', '20:00'],
      duty: '콘텐츠 계정 6개(숏폼 본계정, 숏폼 부계정, 라이브 계정, 롱폼 채널, 블로그, 해외 계정)를 관리합니다. 근무할 때마다 팔로워·조회·읽음을 수집하고 반응이 좋은 주제를 골라냅니다. 3일 넘게 새 글이 없으면 CEO에게 알리고, 광고·협업 제안은 CEO에게 보고합니다.',
      series: series(4200, 3000, 9),
      metrics: [['팔로워 합계', '95,048', '계정 6개'], ['이번 주 새 팔로워', '+80', '지난주 전체 +62'], ['이번 주 노출', '11,450', '조회 / 읽음 / 노출'], ['이번 주 새 게시물', '0개', '3일째 없음']],
      note: '하루 3번 숏폼 본·부계정, 라이브 계정, 롱폼 채널, 블로그, 해외 계정을 수집합니다. 반응이 좋은 주제를 CEO에게 보고하면 CEO가 올릴지 물어봅니다.',
      items: [
        it({ id: 'dy1', name: '숏폼 본계정', sub: '조회 +1.09만', value: '6.23만', delta: '+74 팔로워', deltaTone: 'up', series: series(2200, 1600, 9), kind: 'level',
          metrics: [['팔로워', '62,300', '10/21 보정'], ['이번 주 새 팔로워', '+74', '지난주 전체 +51'], ['이번 주 새 조회', '+10,872', ''], ['이번 주 새 게시물', '0', '']], note: '3일째 새 영상이 없어 주제 후보를 CEO에게 보고했습니다.' }),
        it({ id: 'dy2', name: '숏폼 부계정', sub: '조회 +0', value: '1.84만', delta: '팔로워', series: series(300, 300, 9), kind: 'level',
          metrics: [['팔로워', '18,400', '10/16 보정'], ['이번 주 새 팔로워', '±0', ''], ['이번 주 새 조회', '±0', ''], ['이번 주 새 게시물', '0', '']], note: '부계정은 업데이트를 멈추고 데이터만 추적합니다.' }),
        it({ id: 'sph', name: '라이브 계정', sub: '조회 +137', value: '9,610', delta: '+1 팔로워', deltaTone: 'up', series: series(120, 120, 9), kind: 'level',
          metrics: [['팔로워', '9,610', ''], ['이번 주 새 팔로워', '+1', ''], ['이번 주 새 조회', '+137', ''], ['이번 주 새 게시물', '0', '']], note: '매일 20:00에 한 번 수집합니다.' }),
        it({ id: 'bili', name: '롱폼 채널', sub: '조회 +303', value: '3,920', delta: '+7 팔로워', deltaTone: 'up', series: series(90, 80, 9), kind: 'level',
          metrics: [['팔로워', '3,920', ''], ['이번 주 새 팔로워', '+7', '10/19부터'], ['이번 주 새 조회', '+303', ''], ['이번 주 새 게시물', '0', '']], note: '댓글에 협업 문의가 2건 있어 비서 Agent에게 넘겼습니다.' }),
        it({ id: 'gzh', name: '블로그', sub: '읽음 +53', value: '640', delta: '+1 팔로워', deltaTone: 'up', series: series(20, 20, 9), kind: 'level',
          metrics: [['팔로워', '640', ''], ['이번 주 새 팔로워', '+1', ''], ['이번 주 읽음', '+53', ''], ['이번 주 새 게시물', '0', '']], note: '블로그는 주 단위로 집계합니다.' }),
        it({ id: 'x', name: '해외 계정', sub: '노출 +178', value: '178', delta: '−3 팔로워', deltaTone: 'down', series: series(30, 30, 9), kind: 'level',
          metrics: [['팔로워', '178', ''], ['이번 주 새 팔로워', '−3', ''], ['이번 주 노출', '+178', ''], ['이번 주 새 게시물', '0', '']], note: '팔로워가 줄었지만 CEO는 당분간 대응하지 않기로 했습니다.' }),
      ],
    },
    {
      id: 'scenic', name: '관광지 Agent', role: '관광지', tabName: '관광지', template: 'scenic', color: '#38d27a', icon: 'mountain',
      big: '3.86만', bigLabel: '이번 주 방문객', last: '13:00', next: '18:00', down: '하루 3회 순회', up: '일일 보고 18:00',
      times: ['09:00', '13:00', '18:00'],
      duty: '관광지 4곳(눈꽃랜드, 꽃바다골, 옛성마을, 별모래만)을 관리합니다. 근무할 때마다 입장객, 입장권·부대 매출, 방문객 평점을 가져옵니다. 수용 한도 근접, 악평 집중, 시설·프로그램 중단은 CEO에게 보고하고, 가격 조정·회차 추가·제휴 계약처럼 돈이 들거나 방향을 바꾸는 일은 CEO에게 넘깁니다.',
      series: series(5500, 2500),
      metrics: [['이번 주 방문객', '38,620', '지난주 전체 52,410'], ['오늘 입장', '5,106', '4곳 합계'], ['입장권 매출', '¥186.4만', '이번 주'], ['평균 평점', '4.6', '악평 12건']],
      note: '매일 09:00 / 13:00 / 18:00 세 번 순회하며 입장·매출·평점을 가져옵니다. 수용 한도에 가까워지거나 프로그램이 중단되면 바로 CEO에게 보고합니다.',
      issues: ['PT-0002 눈꽃랜드 토요일 예상 방문객이 수용의 85% 초과, 개찰구 2곳 추가', 'PT-0008 별모래만 야간 공연 제휴 계약, 상대 서명 대기'],
      items: [
        it({ id: 'snow', name: '눈꽃랜드', sub: '오늘 입장 2,184', value: '1.52만', delta: '이번 주 방문객', series: series(2200, 1000),
          metrics: [['이번 주 방문객', '15,230', '지난주 전체 21,060'], ['오늘 입장', '2,184', '수용 6,000'], ['입장권', '¥98.6만', '평균 ¥168'], ['평점', '4.7', '악평 3건']],
          note: '실내 항온 눈썰매장. 주말 방문객이 가장 많아 수용 85%에 가까워지면 개찰구 추가를 CEO에게 보고합니다.' }),
        it({ id: 'flower', name: '꽃바다골', sub: '오늘 입장 1,306', value: '9,860', delta: '이번 주 방문객', series: series(1400, 700),
          metrics: [['이번 주 방문객', '9,860', '지난주 전체 14,320'], ['오늘 입장', '1,306', '수용 8,000'], ['입장권', '¥39.4만', '평균 ¥98'], ['평점', '4.4', '악평 5건']],
          note: '꽃 시즌이 끝나 가고, 악평은 관람차 대기에 몰려 있습니다. 새 시즌 꽃밭은 12월 하순에 엽니다.' }),
        it({ id: 'palace', name: '옛성마을', sub: '오늘 입장 862', value: '7,420', delta: '이번 주 방문객', series: series(1050, 500),
          metrics: [['이번 주 방문객', '7,420', '지난주 전체 9,180'], ['오늘 입장', '862', '수용 3,000'], ['입장권', '¥29.7만', '평균 ¥80'], ['평점', '4.8', '악평 1건']],
          note: '전통 건축 단지. 해설 예약이 꽉 찼고, 야간 조명 쇼는 매일 19:30에 합니다.' }),
        bay(),
      ],
    },
    {
      id: 'shop', name: '매장 Agent', role: '매장', tabName: '매장', template: 'shop', color: '#ff5468', icon: 'gem',
      big: '¥28.6만', bigLabel: '이번 주 매출', last: '15:00', next: '21:00', down: '업무 배분 2건', up: '일일 보고 21:00',
      times: ['10:00', '15:00', '21:00'],
      duty: '매장 2곳(찻집, 기념품점)을 관리합니다. 근무할 때마다 방문객 수, 구매 건수, 매출을 가져와 구매 전환율과 객단가를 계산합니다. 반품·불만·재고 부족·리베이트 불일치는 CEO에게 보고하고, 가격 조정·할인 행사·대량 입고처럼 돈이 드는 일은 CEO에게 넘깁니다.',
      series: series(40000, 20000), sensitive: true,
      metrics: [['이번 주 매출', '¥28.6만', '지난주 전체 ¥41.2만'], ['방문객 수', '3,412', '단체 86팀'], ['구매 전환율', '18.6%', '635건'], ['객단가', '¥450', '']],
      note: '매일 10:00 / 15:00 / 21:00에 두 매장의 방문·구매·매출을 가져옵니다. 반품·불만·품절은 CEO에게 보고하고, 돈이 드는 일은 창업자가 결정합니다.',
      issues: ['PT-0003 찻집 단체 반품 2건 확인, 전액 환불 여부 결정'],
      items: [
        it({ id: 'agar', name: '찻집', sub: '이번 주 262건', value: '¥12.4만', delta: '이번 주', series: series(17000, 9000), sensitive: true, unit: '¥',
          metrics: [['이번 주 매출', '¥12.4만', '지난주 전체 ¥17.9만'], ['방문객 수', '1,688', ''], ['구매', '262건', '구매 전환율 15.5%'], ['객단가', '¥473', '']],
          note: '녹차와 홍차가 가장 잘 팔립니다. 단체 반품 2건을 확인 중입니다.' }),
        it({ id: 'jewel', name: '기념품점', sub: '이번 주 373건', value: '¥16.2만', delta: '이번 주', series: series(23000, 11000), sensitive: true, unit: '¥',
          metrics: [['이번 주 매출', '¥16.2만', '지난주 전체 ¥23.3만'], ['방문객 수', '1,724', ''], ['구매', '373건', '구매 전환율 21.6%'], ['객단가', '¥434', '']],
          note: '엽서가 가장 많이 나가고, 냉장고 자석은 매주 새 디자인을 들여옵니다.' }),
      ],
    },
    {
      id: 'ops', name: '운영 · 지식 베이스', role: '운영', template: 'generic', special: 'knowledge', color: '#9b7bff', icon: 'db',
      big: '0', bigLabel: '지난번 등록 항목', last: '아직 실행 전', next: '22:30', down: '매일 밤 정리', up: '등록 0건',
      times: ['22:30'],
      duty: '매일 밤 각 부서의 일일 보고, CEO의 결정, 창업자의 결정을 지식 카드로 정리해 지식 베이스에 넣어, 어떤 Agent가 맡아도 회사 전체 상황을 알 수 있게 합니다. 사실과 결론만 기록하고 일상적인 흐름은 적지 않습니다. 프로세스를 바꿀 만한 점은 "지식 제안"으로 씁니다.',
      // 카드와 하위 항목 세 개의 숫자는 kb.ts의 refreshKb가 실제 데이터로 계산합니다. 여기서는 자리만 잡아 둡니다
      series: [],
      metrics: [],
      note: '매일 밤 22:30에 그날 각 부서의 새 내용을 지식 베이스에 정리합니다. 모든 Agent가 언제든 조회할 수 있어, 누가 맡아도 회사 전체 상황을 압니다.',
      items: [
        it({ id: 'kb1', name: '지식 정리', sub: '', value: '', delta: '', series: [], metrics: [], note: '' }),
        it({ id: 'kb2', name: '지식 제안', sub: '', value: '', delta: '', series: [], metrics: [], note: '' }),
        it({ id: 'kb3', name: '상태 스냅숏', sub: '', value: '', delta: '', series: [], metrics: [], note: '' }),
      ],
    },
    {
      id: 'assistant', name: '비서 Agent', role: '비서', template: 'generic', color: '#ffc53d', icon: 'trophy',
      big: '0', bigLabel: '개 대회 마감 임박', last: '07:35', next: '내일 07:30', down: '매일 점검', up: '새로 발견 16',
      times: ['07:35'],
      duty: '창업자의 개인 비서입니다. 매일 업계 대회, 업계 포럼, 협업 기회, 네트워킹 행사를 살펴보고, 창업자가 그동안 가장 많이 참여한 유형 순으로 정리해 일정에 넣습니다. 마감이나 시작이 가까우면 미리 알려 줍니다. 신청이나 결제가 필요한 일은 CEO에게 보고합니다.',
      series: series(10, 8, 9),
      metrics: [['업계 대회', '5', '새로 발견 · 마감 임박 0'], ['업계 포럼', '11', '30일 안에 84회 개최'], ['협업 기회', '4', '오늘'], ['일정', '5', '7일 안에 11건']],
      note: '나의 개인 비서: 업계 대회, 업계 포럼, 협업 기회, 네트워킹 행사를 살펴 일정에 넣고 때가 되면 알려 줍니다.',
      items: [
        it({ id: 'a1', name: '업계 대회', sub: '마감 임박 0개 · 오늘…', value: '5', delta: '새로 발견', series: series(2, 2, 9), metrics: [['새로 발견', '5'], ['마감 임박', '0'], ['신청 완료', '1'], ['상금', '$120k']], note: '매일 07:30에 업계 대회를 살펴봅니다.' }),
        it({ id: 'a2', name: '업계 포럼', sub: '30일 안에 84회 개최', value: '11', delta: '새로 발견', series: series(4, 3, 9), metrics: [['새로 발견', '11'], ['30일 안', '84회'], ['참석 추천', '3'], ['온라인', '6']], note: '그동안 가장 많이 참석한 유형 순으로 정렬합니다.' }),
        it({ id: 'a3', name: '협업 기회', sub: '오늘 · 일부 완료', value: '4', delta: '건', series: series(2, 2, 9), metrics: [['오늘', '4건'], ['지역 검색', '3/4 지역 완료'], ['적합도 80% 이상', '1'], ['연락함', '0']], note: '여러 지역의 협업 기회를 검색합니다.' }),
        it({ id: 'a4', name: '일정', sub: '7일 안에 11건', value: '5', delta: '건 오늘', series: series(3, 3, 9), metrics: [['오늘', '5건'], ['7일 안', '11건'], ['겹침', '0'], ['다음 일정', '14:00']], note: '대회, 포럼, 미팅이 모두 일정에 들어가고 시간이 되면 알려 줍니다.' }),
      ],
    },
  ];
}

const initLogs: [string, string][] = [
  ['知识管家', `지식 정리 ${md(-1)}: 새 항목 1건: 콘텐츠 업데이트 주기`],
  ['CEO', '총람: 콘텐츠 Agent가 하루 3번 수집, 매일 밤 22시 집계'],
  ['콘텐츠', '숏폼 부계정 영상 목록을 빠짐없이 가져오도록 수정(영상 12개)'],
  ['운영', `상태 스냅숏 ${md(-1)}`],
  ['CEO', '업무: PT-0012를 이커머스에 배분'],
  ['CEO', '업무: PT-0010을 이커머스에 배분'],
  ['운영', `야간 루틴 ${md(0)}: 목록, 변경 기록, 상태판, 증분 결과`],
  ['CEO', '순찰: 각 부서 변화 없음'],
  ['매장', '일일 보고: 찻집 ¥12.4만, 기념품점 ¥16.2만, 구매 전환율 18.6%'],
  ['CEO', '순찰: 변화를 발견해 CEO가 확인함'],
  ['관광지', '순회 완료: 관광지 4곳 오늘 입장 5,106명'],
  ['비서', '매일 점검: 업계 대회 +5, 업계 포럼 +11, 협업 기회 +4'],
  ['이커머스', '일일 보고: 이번 주 매출 $412.50, 13건'],
  ['콘텐츠', '보고: 이번 주 신규 도달 +1.15만'],
  ['CEO', '창업자에게 보고: 결정 대기 3건, CEO 처리 중 4건'],
];

const PROFIT = '해외몰: 주문 금액 − 플랫폼 수수료(수수료 + 물류) − 위탁 생산 원가 ≈ 총이익. 핸드메이드몰 수수료는 권한을 받아야 읽을 수 있습니다.';
const ago = (days: number) => new Date(Date.now() - days * 86400000).toISOString();

function seedTodos(): Todo[] {
  return [
    { id: 't7', code: 'PT-0007', pri: 'P0', title: '핸드메이드몰 매장 B: 핸드메이드 신상품 3개(S01, S02, S03) 확인 후 등록', dept: 'ecom', status: 'wait', owner: '等你拍板', due: md(0), dueKind: '复查', notes: [] },
    { id: 't1', code: 'PT-0001', pri: 'P0', title: '자사몰 매장 D: 무료 쇼핑 노출 시작', dept: 'ecom', status: 'wait', owner: '等你拍板', due: md(4), dueKind: '到期', notes: [] },
    { id: 't5', code: 'PT-0005', pri: 'P0', title: '핸드메이드몰 매장 B 신상품: 소규모 가격 테스트, 상품 설명 일괄 정리', dept: 'ecom', status: 'wait', owner: '等你拍板', due: md(4), dueKind: '到期', notes: [] },
    { id: 't2', code: 'PT-0002', pri: 'P1', title: '눈꽃랜드 토요일 예상 방문객이 수용의 85% 초과, 개찰구 2곳 추가', dept: 'scenic', status: 'ceo', owner: 'CEO 在做', due: md(0), dueKind: '复查', notes: [] },
    { id: 't3', code: 'PT-0003', pri: 'P1', title: '찻집 단체 반품 2건 확인, 전액 환불 여부 결정', dept: 'shop', status: 'ceo', owner: 'CEO 在做', due: md(0), dueKind: '复查', notes: [] },
    { id: 't8', code: 'PT-0008', pri: 'P1', title: '별모래만 야간 공연 제휴 계약, 상대 서명 대기', dept: 'scenic', status: 'external', owner: '等外部', due: md(4), dueKind: '复查', notes: [] },
    { id: 't10', code: 'PT-0010', pri: 'P2', title: '해외몰 추가 주문·수수료 추정 확인', dept: 'ecom', status: 'ceo', owner: 'CEO 在做', due: md(-1), dueKind: '复查', notes: [] },
    { id: 't12', code: 'PT-0012', pri: 'P2', title: '숏폼 부계정 주제 회고, 업데이트 재개 여부 결정', dept: 'content', status: 'ceo', owner: 'CEO 在做', due: md(2), dueKind: '提交', notes: [] },
    { id: 't9', code: 'PT-0009', pri: 'P2', title: '지식 제안: 매장별 이익 계산법', dept: 'ops', status: 'done', owner: '已通过 · 写进知识库了', due: md(-2), dueKind: '到期', notes: [],
      kind: 'proposal', prop: { title: '매장별 이익 계산법', body: PROFIT }, at: ago(3), actAt: ago(2.4) },
    { id: 't11', code: 'PT-0011', pri: 'P2', title: '지식 제안: 현장 보고 마감 시간', dept: 'ops', status: 'wait', owner: '等你拍板', due: md(2), dueKind: '到期',
      kind: 'proposal', prop: { title: '현장 보고 마감 시간', body: '각 지점은 그날 숫자를 늦어도 21:30까지 보고합니다. 21:30까지 보고하지 않은 지점은 다음 날 CEO 첫 순찰 때 점장에게 알립니다.' }, at: ago(0.5),
      notes: [{ by: '知识管家', to: '相关人员', text: '승인되면 지식 베이스에 기록하고, 앞으로 모든 Agent가 이대로 합니다:\n각 지점은 그날 숫자를 늦어도 21:30까지 보고합니다. 21:30까지 보고하지 않은 지점은 다음 날 CEO 첫 순찰 때 점장에게 알립니다.\n이유: 이번 주에 보고가 늦은 날이 3일이라, 일일 보고에 수집한 숫자만 쓸 수 있었습니다', t: '22:30', handled: true }] },
  ];
}

// 부서가 바뀌면(예: 오픈소스→관광지, 투자→매장) 1을 올립니다: 예전 데이터는 버리고 새 부서로 다시 만듭니다
export const WORLD_VERSION = 4;

export function makeWorld(): World {
  const now = Date.now();
  let id = 0;
  const w: World = {
    v: WORLD_VERSION,
    company: { name: 'JUWON OS', founder: '예시 창업자', initials: '창', model: 'claude-opus-5-5' },
    ceo: { rounds: 8, acts: 4, last: '07:28', following: 4, status: '巡视中', day: new Date().toDateString() },
    depts: makeDepts(),
    todos: seedTodos(),
    issues: [],
    subs: [],
    logs: initLogs.map(([role, text], i) => ({ id: ++id, t: hm(new Date(now - (initLogs.length - i) * 19 * 60000)), role, text })),
    knowledge: [
      { id: 'k1', at: ago(2.4), title: '매장별 이익 계산법', body: PROFIT, from: 'PT-0009' },
      { id: 'k2', at: new Date(now - 86400000).toISOString(), title: '콘텐츠 업데이트 주기', body: '3일 넘게 새 글이 없으면 콘텐츠 Agent가 CEO에게 알립니다. 숏폼 부계정은 업데이트를 멈추고 데이터만 추적합니다.' },
    ],
    runs: {},
    aiCount: 22,
    aiDay: new Date().toDateString(),
    seq: 100,
  };
  refreshKb(w);
  return w;
}
