-- BGameT — схема Supabase (виконати один раз у SQL Editor)

-- Профілі (заповнюються клієнтом після входу)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null default '',
  display_name text not null default '',
  created_at timestamptz not null default now()
);

-- Запити в друзі (accepted = дружба між sender_id і receiver_id)
create table if not exists public.friend_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users (id) on delete cascade,
  receiver_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  unique (sender_id, receiver_id)
);

-- Запрошення поіграти
create table if not exists public.game_invites (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users (id) on delete cascade,
  receiver_id uuid not null references auth.users (id) on delete cascade,
  game_type text not null default 'Гра',
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now()
);

-- Підсумки завершених ігор (без збереження стану гри — лише статистика)
create table if not exists public.game_results (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  tools text[] not null default '{}',
  rolls int not null default 0,
  players jsonb not null default '[]',
  finished_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists friend_requests_receiver_idx
  on public.friend_requests (receiver_id, status);
create index if not exists friend_requests_sender_idx
  on public.friend_requests (sender_id, status);
create index if not exists game_invites_receiver_idx
  on public.game_invites (receiver_id, status);
create index if not exists game_invites_sender_idx
  on public.game_invites (sender_id, status);
create index if not exists game_results_user_idx
  on public.game_results (user_id, finished_at desc);

-- Row Level Security
alter table public.profiles enable row level security;
alter table public.friend_requests enable row level security;
alter table public.game_invites enable row level security;
alter table public.game_results enable row level security;

-- Профілі: свої читати/писати; профілі інших читати (пошук друга за email)
drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select" on public.profiles
  for select to authenticated using (true);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated with check (id = auth.uid());

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- Запити в друзі
drop policy if exists "friend_requests_select" on public.friend_requests;
create policy "friend_requests_select" on public.friend_requests
  for select to authenticated
  using (sender_id = auth.uid() or receiver_id = auth.uid());

drop policy if exists "friend_requests_insert_own" on public.friend_requests;
create policy "friend_requests_insert_own" on public.friend_requests
  for insert to authenticated with check (sender_id = auth.uid());

drop policy if exists "friend_requests_update" on public.friend_requests;
create policy "friend_requests_update" on public.friend_requests
  for update to authenticated
  using (sender_id = auth.uid() or receiver_id = auth.uid())
  with check (sender_id = auth.uid() or receiver_id = auth.uid());

drop policy if exists "friend_requests_delete" on public.friend_requests;
create policy "friend_requests_delete" on public.friend_requests
  for delete to authenticated
  using (sender_id = auth.uid() or receiver_id = auth.uid());

-- Запрошення на гру
drop policy if exists "game_invites_select" on public.game_invites;
create policy "game_invites_select" on public.game_invites
  for select to authenticated
  using (sender_id = auth.uid() or receiver_id = auth.uid());

drop policy if exists "game_invites_insert_own" on public.game_invites;
create policy "game_invites_insert_own" on public.game_invites
  for insert to authenticated with check (sender_id = auth.uid());

drop policy if exists "game_invites_update" on public.game_invites;
create policy "game_invites_update" on public.game_invites
  for update to authenticated
  using (sender_id = auth.uid() or receiver_id = auth.uid())
  with check (sender_id = auth.uid() or receiver_id = auth.uid());

drop policy if exists "game_invites_delete" on public.game_invites;
create policy "game_invites_delete" on public.game_invites
  for delete to authenticated using (sender_id = auth.uid());

-- Підсумки ігор: свої читати/писати; друзі читають для спільної статистики
drop policy if exists "game_results_select" on public.game_results;
create policy "game_results_select" on public.game_results
  for select to authenticated
  using (
    user_id = auth.uid()
    or user_id in (
      select case
        when sender_id = auth.uid() then receiver_id
        else sender_id
      end
      from public.friend_requests
      where status = 'accepted'
        and (sender_id = auth.uid() or receiver_id = auth.uid())
    )
  );

drop policy if exists "game_results_insert_own" on public.game_results;
create policy "game_results_insert_own" on public.game_results
  for insert to authenticated with check (user_id = auth.uid());
-- =========================
-- PUBLIC GAMES CATALOG (shared)
-- =========================
-- Shared game templates. Readable by everyone (including anon) so games can be played without account.
-- Insert allowed for anon/authenticated to support "publish game" from the app.
create table if not exists public.public_games (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  min_players int not null default 2,
  max_players int not null default 4,
  payload jsonb not null default '{}'::jsonb,
  author_name text not null default '',
  created_at timestamptz not null default now()
);

alter table public.public_games enable row level security;

drop policy if exists "public_games_select_all" on public.public_games;
create policy "public_games_select_all" on public.public_games
  for select to anon, authenticated
  using (true);

drop policy if exists "public_games_insert_all" on public.public_games;
create policy "public_games_insert_all" on public.public_games
  for insert to anon, authenticated
  with check (char_length(title) between 1 and 60);
