# 와르르 공단 · 서버 포함 배포 키트

> **이 저장소의 `main` 브랜치가 Cloudflare Workers 버전이에요.**
> 예전 GitHub Pages + Supabase(구글 로그인) 버전은 커밋 `9b93a65`에 그대로 남아 있어 필요하면 되돌릴 수 있어요.
> 루트의 `index.html`은 예전 GitHub Pages 주소로 들어온 사람을 새 주소로 보내는 이사 안내 페이지예요(게임 배포와 무관).

주소: `https://warr-gongdan.praiser0852.workers.dev/` (프롬프터캠과 같은 계정)

```
wrangler.toml     Worker 설정 (이름, 게임 파일 폴더, D1 연결)
src/worker.js     서버 코드: /api/* 만 처리
schema.sql        D1 데이터베이스 표 만들기
public/           게임 파일 (압축·도메인 잠금·보안 헤더 적용본), admin.html(관리 페이지),
                  privacy.html(개인정보처리방침), ads.txt(애드센스 승인 후 게시자 ID 입력)
index.html        예전 GitHub Pages 주소 → 새 주소 이사 안내 (Workers 배포와 무관)
test/             로컬 시험 도구 (배포와 무관)
```

## 처음 배포 (PC에서 약 15분)

1. **GitHub 저장소**: 이미 `praiser0852-sys/warr-gongdan`의 `main` 브랜치에 올라가 있어요.
2. **D1 데이터베이스 만들기**: Cloudflare 대시보드의 **D1** 메뉴 → Create → 이름 `warr-gongdan`.
   - 만든 데이터베이스의 **Database ID**를 복사해 `wrangler.toml`의 `database_id = "..."`에 붙여 넣고 저장소에 반영해요.
   - 데이터베이스의 **Console** 탭에 `schema.sql` 내용을 붙여 넣고 실행해요.
3. **Worker 만들기**: Workers & Pages → Create → GitHub 저장소 가져오기 → `warr-gongdan` 선택 → 배포 브랜치 `main` → Deploy.
   (프롬프터캠을 연결했던 것과 같은 방식이에요. 이후로는 저장소에 올리면 자동 배포돼요.)
4. **비밀값 넣기**: 만든 Worker → Settings → Variables and Secrets → Add, 형식은 **Secret**.
   - `ROUND_SECRET`: 아무도 모르는 긴 문자열(30자 이상 아무 글자). 판 서명용, **필수**.
   - `ADMIN_TOKEN`: 관리 페이지 비밀번호로 쓸 긴 문자열.
5. **확인**
   - `https://warr-gongdan.praiser0852.workers.dev/` → 게임이 열리고 랭킹 배지가 **실시간**이면 성공.
   - `/api/today` → 오늘의 맵이 JSON으로 보이면 서버 정상.
   - `/admin.html` → ADMIN_TOKEN을 넣으면 관리 기능이 열려요.

## 서버가 하는 일

- **판 시작**: 랭킹전을 누르면 서버가 판 번호와 서명을 발급해요. 끝날 때 그 판으로만 점수를 낼 수 있어요.
- **점수 검사**: 10초 안에 낸 점수, 발사 없이 얻은 점수, 맵별 상한을 넘는 점수는 랭킹에 넣지 않아요.
  상한은 쉬지 않고 쏘는 봇의 최고점 × 3이고, 상한의 60%를 넘는 기록은 관리 페이지에 '검토'로 표시돼요.
- **랭킹**: 기기마다 하루 최고 기록 하나만 남기고, 팀 점수는 그 합이에요(20초 캐시).
- **폭주 제한**: 기기당 하루 150판, 같은 IP에서 10분에 120판까지. IP는 원문을 저장하지 않고 변환값만 남겨요.
- **오늘의 맵**: 일정표에 지정한 맵, 없으면 게임과 같은 14일 순환표. 공단 팩(지도 파일)을 올려 일정에 넣으면 게임 업데이트 없이 새 맵이 나와요.
- **정리**: 매일 04:00(KST) 30일 지난 판 기록을 지워요.

## 관리 페이지 (`/admin.html`)

- 날짜별 오늘의 맵 지정·해제
- 공단 팩 올리기: `osm_to_warr.py`로 만든 지도 JSON
- 의심·거부 기록 보기, 랭킹에서 기록 지우기
- 맵별 점수 상한 바꾸기

## 선택: 봇 차단(Turnstile)

자동 제출이 문제가 되면 켜세요. 대시보드 Turnstile에서 사이트 키·비밀 키를 만들고,
`TURNSTILE_SECRET` 비밀값을 넣은 뒤 게임 파일을 `--turnstile 사이트키`로 다시 빌드하면 돼요.

## 애드센스 준비

- `public/privacy.html`: 익명 랭킹 기록 기준으로 새로 고친 개인정보처리방침(문의 praiser99@gmail.com). 게임 메뉴 하단에서 링크돼요.
- `public/ads.txt`: 애드센스 승인 후 `pub-…`를 실제 게시자 ID로 바꾸고 맨 앞 `#`을 지우세요.

## 주소를 바꿀 때

내 도메인을 연결하면 공유 미리보기 주소와 도메인 잠금을 새 주소로 맞춰 게임 파일을 다시 빌드해야 해요.
(`make_dist.py https://새주소/ --out server/public`)

## 로컬 시험 (선택, Node 22 이상)

```
node test/local.mjs public 8787     # 가짜 D1으로 서버+게임 실행
node test/api_test.mjs              # 서버 규칙 20가지 시험
```
