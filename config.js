/* ==========================================================================
   와르르 공단 — 배포 설정 파일
   --------------------------------------------------------------------------
   · 아래 두 값을 비워 두면 '로컬 데모 모드'로 동작합니다.
     (브라우저 저장소에만 랭킹이 쌓이고, 구글 로그인 버튼은 안내만 표시)
   · Supabase 프로젝트를 만들고 supabase/schema.sql 을 실행한 뒤
     Project Settings → API 에서 값 두 개를 복사해 넣으면 실시간 랭킹이 켜집니다.
   · anon key 는 공개되어도 되는 키입니다. service_role 키는 절대 넣지 마세요.
   ========================================================================== */
window.APP_CONFIG = {
  APP_NAME: '와르르 공단',

  /* 1) Supabase — 예: 'https://abcdefghijklmno.supabase.co' */
  SUPABASE_URL: '',

  /* 2) Supabase anon public key — 예: 'eyJhbGciOiJIUzI1NiIsInR5cCI6...' */
  SUPABASE_ANON_KEY: '',

  /* 3) supabase-js CDN (그대로 두면 됩니다) */
  SUPABASE_CDN: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js',

  /* 4) 애드센스 승인에 필요한 개인정보처리방침 경로 */
  PRIVACY_URL: 'privacy.html',

  /* 5) 문의 이메일 (개인정보처리방침·애드센스 심사에 표시됩니다) */
  CONTACT_EMAIL: 'praiser99@gmail.com',

  /* 6) 보상형 광고 SDK를 연결한 뒤 true 로 바꾸고,
        window.warrShowRewardedAd = async () => true/false 를 정의하세요. */
  ADS_ENABLED: false,

  /* 7) 1일 무제한 패스 결제 페이지(토스페이먼츠·Stripe 링크 등)를 넣으면
        '⚡ 1일 무제한 패스' 버튼이 그 주소로 이동합니다. */
  PAYMENT_URL: ''
};
