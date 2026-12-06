# 와르르 공단 — 배포 패키지 (1인 서비스 공통 뼈대 통합본)

산업단지를 블록으로 지어 놓고 마음껏 무너뜨리는 WebGL 복셀 게임입니다.
기존 게임(5개 산업단지 · 무기 6종 Lv5 강화 · 소모품 · 합성 사운드 · 실제 지도 불러오기)은 **그대로** 두고,
`1인_AI서비스_공통뼈대_가이드`의 표준 뼈대(**Supabase 구글 로그인 + 개인·팀 랭킹**, **배포·수익화 준비**)를 얹었습니다.

- 로그인 없이 바로 플레이 (30초 체험 원칙)
- 기록을 남길 때만 구글 로그인
- Supabase 키를 넣기 전에는 **로컬 데모 모드**로 조용히 동작 (콘솔 에러 없음)
- 광고·패스 결제는 `window.WarrMonetization` 훅에 연결

---

## 1. 폴더 구성

```text
warr-gongdan/
├── index.html              게임 전체 + 랭킹·수익화 UI (단일 파일)
├── config.js               ★ Supabase URL / anon key / 앱 설정
├── privacy.html            개인정보처리방침 (구글 로그인·애드센스 심사용)
├── ads.txt                 애드센스 인증 파일 (예시, 주석 안내)
├── robots.txt              검색 로봇 안내
├── og-image.png            공유 미리보기 이미지 (1200×630)
└── supabase/
    └── schema.sql          테이블·RLS·팀 집계 뷰·프로필 자동 생성 트리거
```

---

## 2. 3분 배포 (Cloudflare Pages 기준)

> **현재 배포 상태 (2026-12-06)**: GitHub Pages에 배포되어 있습니다.
> - 라이브: <https://praiser0852-sys.github.io/warr-gongdan/>
> - 저장소: <https://github.com/praiser0852-sys/warr-gongdan> (public, `main` 브랜치 `/` 루트)
> - `index.html`의 canonical·OG URL은 위 주소로 치환되어 있습니다.
>
> GitHub Pages 재배포는 `main` 브랜치에 커밋을 push하면 자동으로 다시 빌드됩니다(1~2분).
> Supabase를 연결할 때 **Site URL / Redirect URLs**에는 `https://praiser0852-sys.github.io/warr-gongdan/`를 넣으세요.

### ① Supabase 프로젝트 만들기 (1분)

1. <https://supabase.com> → **New project** (리전: `Northeast Asia (Seoul)` 권장)
2. 프로젝트가 뜨면 왼쪽 메뉴 **SQL Editor** → **New query**
3. 이 패키지의 `supabase/schema.sql` 내용을 **전부 복사해 붙여넣고 RUN**
   → `profiles`, `scores`, `team_totals` 뷰, RLS 정책, 프로필 자동 생성 트리거가 만들어집니다.

### ② config.js 에 키 넣기 (30초)

**Project Settings → API** 에서 두 값을 복사합니다.

```js
// config.js
SUPABASE_URL: 'https://abcdefghijklmno.supabase.co',
SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...'
```

> `anon public` 키만 넣으세요. `service_role` 키는 절대 브라우저에 넣으면 안 됩니다.

### ③ 구글 로그인 켜기 (30초)

1. Supabase → **Authentication → Providers → Google** 사용 설정
2. Google Cloud Console → **API 및 서비스 → 사용자 인증 정보 → OAuth 클라이언트 ID(웹 애플리케이션)** 생성
   - 승인된 리디렉션 URI: `https://<프로젝트ID>.supabase.co/auth/v1/callback`
3. 발급받은 Client ID / Client Secret 을 Supabase Google 설정에 입력
4. Supabase → **Authentication → URL Configuration**
   - **Site URL**: 배포 도메인 (예: `https://praiser0852-sys.github.io/warr-gongdan/`)
   - **Redirect URLs** 에 같은 주소와 `http://localhost:8000` 추가

### ④ 배포 (1분)

**Cloudflare Pages (무료·가장 빠름)**

1. <https://dash.cloudflare.com> → **Workers & Pages → Create → Pages → Upload assets**
2. 이 폴더(`warr-gongdan`)를 통째로 끌어다 놓고 **Deploy**
3. 발급된 `https://<이름>.pages.dev` 주소를 ③의 Site URL / Redirect URLs 에도 추가

**Vercel**

```bash
npm i -g vercel
cd warr-gongdan
vercel --prod          # 정적 사이트로 자동 인식
```

**로컬에서 먼저 확인**

```bash
cd warr-gongdan
python3 -m http.server 8000
# 브라우저에서 http://localhost:8000
```

> `index.html` 을 파일로 더블클릭(file://)해도 게임은 돌지만, 구글 로그인 리디렉션과
> Supabase 통신은 http(s) 주소에서만 동작합니다. 로컬 테스트는 위 서버를 쓰세요.

---

## 3. 배포 후 5분 점검 체크리스트

- [ ] 첫 화면에서 로그인 없이 스테이지를 눌러 바로 플레이되는가
- [ ] 정산 화면에서 **🏆 구글 로그인으로 내 기록 남기기** → 구글 계정 선택 → 돌아온 뒤 **내 기록 랭킹에 저장**이 되는가
- [ ] 메뉴 **랭킹** 탭에 개인 Top 10과 팀별 누적 점수가 뜨는가 (배지가 `실시간`인가)
- [ ] 다른 기기/시크릿 창에서 같은 랭킹이 보이는가 (Supabase 동작 확인)
- [ ] 무기고 탭의 **🎬 광고 보고 1회 무료** 가 데모 안내를 띄우는가
- [ ] 하단 **개인정보처리방침** 링크가 열리는가
- [ ] 모바일(390×844)에서 가로 스크롤이 생기지 않는가
- [ ] `https://내도메인/ads.txt` 가 열리는가

---

## 4. 랭킹 구조

| 테이블·뷰 | 내용 |
| --- | --- |
| `profiles` | 로그인 사용자 프로필(닉네임·프로필 사진). 본인만 읽기/쓰기 |
| `scores` | 한 판마다 한 행. `user_id`, `nickname`(사본), `team_id`, `stage_id`, `stage_name`, `tier`, `score`, `destroyed_pct`, `created_at` |
| `team_totals` | `scores` 를 팀별로 합산한 뷰 (`total_score`, `plays`, `players`, `best_score`) |

보안(RLS):

- `scores` 는 **누구나 조회**, **등록은 로그인한 본인만**(`auth.uid() = user_id`), **수정 불가**, 삭제는 본인 것만
- `profiles` 는 본인만 접근 (랭킹에는 `scores.nickname` 사본을 쓰므로 남의 프로필을 읽을 필요가 없음)

> 닉네임을 바꾸고 싶으면 `scores` 는 append-only 이므로, 새 기록부터 새 닉네임으로 쌓입니다.
> 과거 기록까지 바꾸려면 SQL Editor에서 `update public.scores set nickname = '새닉네임' where user_id = '...';`

---

## 5. 수익화 연결 지점

### 보상형 광고 (`🎬 광고 보고 1회 무료`)

`config.js` 에서 `ADS_ENABLED: true` 로 바꾸고, 광고 SDK 로더에서 아래 함수를 정의하세요.
게임 쪽 코드는 건드릴 필요가 없습니다.

```html
<!-- 예: 광고 SDK 로드 후 -->
<script>
window.warrShowRewardedAd = async function () {
  // 광고를 끝까지 봤으면 true, 건너뛰었거나 실패하면 false
  return await myAdSdk.showRewarded();
};
</script>
```

- 연결 전(데모): 안내 토스트 + **테스트 보상 1회**(점수 2배 1개)만 지급됩니다.
- 연결 후: `true` 를 돌려주면 `WarrMonetization` 이 소모품 1개를 지급합니다.

### 1일 무제한 패스 (`⚡ 1일 무제한 패스`)

- `PAYMENT_URL` 에 토스페이먼츠·Stripe 결제 페이지 주소를 넣으면 그쪽으로 `?product=pass_1d` 를 붙여 이동합니다.
- 결제 성공 후 돌아올 때 아래처럼 패스를 켜 주세요.

```js
localStorage.setItem('warr-pass-until', String(Date.now() + 24 * 60 * 60 * 1000));
```

- 패스가 켜져 있으면 소모품(핵·점수 2배)이 줄지 않고 무기 도크에 `∞` 로 표시됩니다.
- 연결 전(데모): **10분 체험 패스**가 켜지고 화면에 `데모` 배지가 붙습니다.

### 노출 위치

- 무기고 탭 → “광고·패스로 한 번 더”
- 결과 화면 → 로그인·랭킹 버튼

---

## 6. 애드센스 승인 준비

1. 커스텀 도메인 연결 (예: Cloudflare Pages → Custom domains)
2. `privacy.html` 의 문의 이메일(`praiser99@gmail.com`)을 실제 운영 메일로 확인
3. `robots.txt` 의 `Sitemap:` 줄에 실제 도메인 sitemap 주소 입력(없으면 그대로 두어도 됨)
4. 애드센스 승인 후 `ads.txt` 의 `pub-...` 를 실제 게시자 ID로 교체
5. 본문 콘텐츠가 부족하면 “게임 소개 / 만든 이유 / 업데이트 노트” 페이지를 1개 추가 (승인에 유리)
6. Google Search Console · 네이버 서치어드바이저에 도메인 등록
   (`documents/웹수익화_애드센스_검색등록_체크리스트.md` 순서 참고)

---

## 7. 데모 모드 / 문제 해결

| 증상 | 원인과 해결 |
| --- | --- |
| 랭킹 배지가 `데모` | `config.js` 의 URL·키가 비었거나 형식이 틀림. `https://xxxx.supabase.co` + 40자 이상 anon key 확인 |
| 로그인 후에도 `데모` | Supabase Redirect URLs 에 배포 도메인이 없음. Site URL 도 함께 확인 |
| `new row violates row-level security policy` | `schema.sql` 의 `scores_insert_own` 정책이 빠졌거나, 로그인 세션이 없음 |
| 랭킹이 비어 있음 | 아직 기록이 없으면 정상. 한 판 정산 후 저장하면 팀 보드에 집계됨 |
| 광고 버튼이 안내만 띄움 | 데모 모드 정상 동작. `ADS_ENABLED` + `window.warrShowRewardedAd` 연결 필요 |
| 팀 보드 조회 오류 | `team_totals` 뷰 생성 실패 여부 확인 (`security_invoker` 는 Postgres 15+ 필요) |

**콘솔 에러 없이 동작하는 모드**: 키가 비어 있으면 supabase-js CDN 을 아예 불러오지 않습니다.
(오프라인·심사·시연에서도 안전)

---

## 8. 기존 게임에서 바뀐 점 (요약)

- 헤드: OG/Twitter 메타, SVG 파비콘, `config.js` 로드
- 메뉴: **랭킹** 탭 추가 (개인 Top 10 + 팀 누적 14팀, 내 팀 강조)
- 무기고: 광고·패스 블록 추가
- 정산: 기록 저장(구글 로그인) + 랭킹 보드 모달 버튼
  - 구글 로그인은 페이지를 새로 여나므로, 로그인 전에 결과를 `warr-pending-run` 에 임시 보관하고
    돌아온 뒤 자동으로 등록합니다 (24시간 이내 기록만)
- 하단: 개인정보처리방침·문의 링크
- 게임 로직: 위 UI 연결용 최소 수정만 (랭킹 제출, 패스 시 소모품 미차감, 도크 `∞` 표시)
  → WebGL 엔진·스테이지 생성·무기·사운드·지도 불러오기 로직은 원본 그대로

---

© 2026 와르르 공단. 실존 기업·브랜드와 무관한 가상 시설을 배경으로 합니다.
