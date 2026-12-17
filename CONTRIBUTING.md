# 기여 가이드

Issue와 Pull Request를 환영합니다. 올리기 전에 아래 규칙을 읽어 주세요.

## 절대 커밋하지 말 것

- `cockpit/.env`(API 키, SMTP 인증 코드, 위챗 AppSecret 등)
- `cockpit/data/` 아래의 모든 파일(계정, 비밀번호 해시, 로그인 토큰, 실행 데이터, 업로드 원본 파일)
- 실제 고객·직원·매장 데이터. 예시 데이터는 반드시 가상의 것을 사용

이 경로들은 `.gitignore`에 들어 있습니다. `git add -f`로 우회하지 마세요.

## 개발 순서

1. 저장소를 Fork하고 `main`에서 새 브랜치를 만드세요. 이름은 `feat/간단한-설명` 또는 `fix/간단한-설명`
2. 수정한 뒤 `cockpit/`에서 아래 명령이 통과하는지 확인하세요.
   ```bash
   npm run check
   npm run build
   ```
3. `main`으로 Pull Request를 올리고, 무엇을 왜 바꿨는지, 어떻게 확인했는지 적어 주세요

## 코드 규칙

- `cockpit/src/engine/`의 파일은 브라우저와 Node 백엔드에서 모두 직접 실행됩니다. 타입은 `import type`으로만 가져오고, 상대 경로에는 `.ts` 확장자를 붙이세요
- 차트는 SVG로 직접 그립니다. 차트 라이브러리를 추가하지 마세요
- 새 의존성을 추가하기 전에 Issue에서 이유를 먼저 설명해 주세요

## 설명이 꼭 필요한 변경

아래 파일을 바꿀 때는 PR에 어떤 판단을 바꿨고 누구에게 영향이 가는지 분명히 적어 주세요.

- 로그인과 권한: `cockpit/server/accounts.ts`, `wx.ts`, `index.ts`
- 업로드와 파일 읽기: `cockpit/server/uploads.ts`

## 커밋 메시지

무엇을 했는지 한 줄로 분명하게 적으세요. 예: `fix(보고 페이지): 휴대폰에서 날짜 선택이 어긋나던 문제 수정`

## 라이선스

기여한 코드는 이 저장소의 [MIT 라이선스](LICENSE)로 배포됩니다.
