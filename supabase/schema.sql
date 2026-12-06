-- ============================================================================
--  와르르 공단 · Supabase 스키마 (schema.sql)
--  사용법: Supabase 대시보드 → 왼쪽 SQL Editor → 아래 전체를 붙여넣고 RUN
--  만든 뒤 config.js 에 Project URL / anon public key 를 넣으면 실시간 랭킹이 켜집니다.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1) 사용자 프로필 (구글 로그인 시 자동 생성)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  nickname   text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- 프로필은 본인만 읽고 씁니다. (랭킹에는 scores.nickname 사본이 쓰입니다)
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

-- ---------------------------------------------------------------------------
-- 2) 점수 기록 (개인 랭킹 · 팀 누적의 원본)
-- ---------------------------------------------------------------------------
create table if not exists public.scores (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references auth.users (id) on delete cascade,
  nickname      text not null default '플레이어',
  team_id       text not null default '기타',
  stage_id      text not null default 'unknown',   -- 예: 'oil2', 'auto1', 'osm'
  stage_name    text default '',
  tier          smallint not null default 1 check (tier between 0 and 3),
  score         integer not null check (score >= 0 and score <= 100000000),
  destroyed_pct numeric(5,2) not null default 0 check (destroyed_pct between 0 and 100),
  meta          jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);

create index if not exists scores_score_idx   on public.scores (score desc);
create index if not exists scores_team_idx    on public.scores (team_id, score desc);
create index if not exists scores_user_idx    on public.scores (user_id, score desc);
create index if not exists scores_created_idx on public.scores (created_at desc);

alter table public.scores enable row level security;

-- 누구나 랭킹 조회 (비로그인 방문자 포함)
drop policy if exists "scores_public_read" on public.scores;
create policy "scores_public_read" on public.scores
  for select to anon, authenticated using (true);

-- 등록은 로그인한 본인 점수만 (점수 조작 방지의 1차선: user_id 위조 불가)
drop policy if exists "scores_insert_own" on public.scores;
create policy "scores_insert_own" on public.scores
  for insert to authenticated with check (auth.uid() = user_id);

-- 기록은 수정 불가(append-only). 삭제는 본인 기록만.
drop policy if exists "scores_delete_own" on public.scores;
create policy "scores_delete_own" on public.scores
  for delete to authenticated using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- 3) 팀별 누적 파괴 점수 (게임의 14개 시즌 팀)
--    security_invoker = true (Postgres 15+, Supabase 기본) → 아래 scores RLS를 그대로 따름
-- ---------------------------------------------------------------------------
create or replace view public.team_totals
with (security_invoker = true) as
select
  team_id,
  count(*)                     as plays,
  count(distinct user_id)      as players,
  sum(score)::bigint           as total_score,
  max(score)                   as best_score,
  max(created_at)              as last_play
from public.scores
group by team_id;

comment on view public.team_totals is '와르르 공단 팀별 누적 파괴 점수 (scores 집계)';

-- ---------------------------------------------------------------------------
-- 4) 구글 로그인 시 프로필 자동 생성 트리거
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, nickname, avatar_url)
  values (
    new.id,
    left(coalesce(
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      split_part(coalesce(new.email, ''), '@', 1),
      '플레이어'
    ), 24),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- 5) 권한 (RLS가 실제 행 단위로 다시 걸러 줍니다)
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select on public.scores to anon, authenticated;
grant insert, delete on public.scores to authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select on public.team_totals to anon, authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- ---------------------------------------------------------------------------
-- 6) 선택: 상위 기록 1개만 남기는 정리 함수 (스팸·용량 관리)
--    select public.trim_scores(1000);  -- 최신 1000건만 남김
-- ---------------------------------------------------------------------------
create or replace function public.trim_scores(keep_rows int default 1000)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.scores
  where id not in (
    select id from public.scores order by created_at desc limit keep_rows
  );
$$;

-- ---------------------------------------------------------------------------
-- 확인용 (RLS 켜짐 상태에서 뷰가 비어 있으면 정상: 아직 기록이 없음)
-- ---------------------------------------------------------------------------
-- select * from public.team_totals order by total_score desc;
-- select nickname, team_id, stage_name, score from public.scores order by score desc limit 10;
