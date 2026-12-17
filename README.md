# JUWON OS · AI Native 조종석

1인 회사를 위한 AI 조종석입니다. 부서마다 AI 에이전트가 근무표에 따라 일하고 CEO 에이전트에게 보고합니다. CEO 에이전트는 정해진 시간마다 순찰하면서 직접 처리할 수 있는 일은 배분하고, 처리할 수 없는 일은 「할 일」로 올려 창업자의 결정을 기다립니다. 지식 베이스는 매일 밤 자동으로 정리됩니다.

> 저장소에 들어 있는 매장 이름, 계정, 숫자는 **모두 가상의 예시 데이터**입니다. 처음 실행할 때 만들어지며, 「설정」에서 자신의 사업에 맞게 바꿀 수 있습니다.
>
> 화면(UI)은 현재 중국어로 되어 있습니다.

## 기능

- 조직도 총람: 창업자 → CEO 에이전트 → 부서 에이전트, 보고와 업무 배분이 실시간으로 흐름
- 부서 페이지: 이커머스, 콘텐츠, 관광지, 매장(전용 페이지)과 범용 페이지
- 할 일과 결정: 승인 / 반려 / 메모 추가
- 현장 보고 페이지 `/staff`: 점장과 직원이 휴대폰으로 그날의 숫자를 보고
- 계정: 이메일 + 비밀번호 로그인, 창업자 → 점장 → 직원 3단계 권한, 선택적으로 위챗 로그인과 이메일 비밀번호 찾기
- 대형 언어 모델: Claude 공식 API 또는 OpenAI 호환 API(예: DeepSeek). 아무것도 설정하지 않으면 비용이 들지 않는 모의(시뮬레이션) 모드로 동작

## 빠른 시작

Node.js 22.18 이상이 필요합니다(백엔드가 TypeScript를 직접 실행합니다).

```bash
cd cockpit
npm ci
cp .env.example .env    # 안내에 따라 채우세요. 비워 두면 모의 모드로 실행됩니다
npm start               # 웹 빌드 + 백엔드 실행 → http://localhost:8787
```

처음 실행하면 창업자 계정 `founder`가 자동으로 만들어지고, 무작위 초기 비밀번호는 실행 로그에 한 번만 표시됩니다.

개발 모드:

```bash
npm --prefix cockpit run dev      # 웹, 5173
npm --prefix cockpit run server   # 백엔드, 8787
npm --prefix cockpit run check    # 타입 검사
```

## 설정

모든 설정은 `cockpit/.env`에 있습니다. 예시는 [`cockpit/.env.example`](cockpit/.env.example)을 보세요. `.env`와 실행 데이터 폴더 `cockpit/data/`는 저장소에 올라가지 않습니다.

## 폴더 구조

- `cockpit/src/engine/`: 브라우저와 백엔드가 함께 쓰는 엔진(근무표, 부서별 로직, 예시 데이터)
- `cockpit/src/`: 웹 화면(React 18 + TypeScript + Vite, 차트는 SVG로 직접 그림)
- `cockpit/server/`: 로컬 백엔드(HTTP / SSE, 계정, 업로드, 메일, 위챗 로그인, 언어 모델 호출)
- `cockpit/scripts/`: 창업자 비밀번호 재설정, 공개 주소 열기, 온라인용 단일 파일 만들기

## 기여하기

먼저 [CONTRIBUTING.md](CONTRIBUTING.md)와 [행동 강령](CODE_OF_CONDUCT.md)을 읽어 주세요. 보안 문제는 공개 Issue가 아니라 [SECURITY.md](SECURITY.md)에 따라 비공개로 알려 주세요.

## 라이선스

[MIT](LICENSE)
