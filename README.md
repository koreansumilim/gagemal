# 가게말 (Gagemal) — 소상공인 셀프 문구 스튜디오

매장 이름과 리뷰만 넣으면 리뷰 답글 3가지 버전이 바로 나오는 소상공인 셀프 문구 도구입니다.
인스타그램·스레드·매장 공지 문구와 해시태그까지 한 번에 만들 수 있습니다.

- **라이브 사이트:** https://koreansumilim.github.io/gagemal/
- **이용약관:** https://koreansumilim.github.io/gagemal/terms.html
- **개인정보처리방침:** https://koreansumilim.github.io/gagemal/privacy.html
- **환불정책:** https://koreansumilim.github.io/gagemal/refund.html
- 문의: koreansumilim@gmail.com

## 동작 방식

- 로그인·서버 없이 브라우저에서 바로 동작하는 정적 사이트입니다(GitHub Pages).
- 기본 문구 생성은 내장된 스마트 규칙 엔진이 브라우저 안에서 처리하며, 입력한 내용은 서버로 보내지 않습니다.
- 무료 체험 3회는 브라우저 localStorage에만 저장됩니다.
- `config.js`에서 브랜드·가격·무료 횟수·결제 링크를 조정할 수 있습니다.
- `api/generate.js`는 AI 모드용 서버리스 함수(Vercel Node 형식) 예시이며, GitHub Pages에서는 실행되지 않습니다(기본 설정 `aiEnabled: false`).

## 파일 구성

| 파일 | 설명 |
|---|---|
| `index.html` | 셀프 문구 스튜디오 본 페이지 |
| `styles.css` | 반응형 스타일 (외부 CDN·웹폰트 없음) |
| `app.js` | 내장 스마트 규칙 엔진 + UI |
| `config.js` | 브랜드·가격·결제 링크·AI 모드 설정 |
| `terms.html` · `privacy.html` · `refund.html` | 약관 3종 |
| `api/generate.js` | AI 문구 생성 서버리스 엔드포인트(선택) |
