-- Счётчик «сейчас на сайте» для Osh Drift (Supabase: SQL Editor -> Run)
-- Открытая страница раз в 40 секунд сообщает о себе. Записи живут около двух минут.

create table if not exists public.online (
  visitor uuid primary key,
  ip_hash text not null,
  seen    timestamptz not null default now()
);
create index if not exists online_seen_idx on public.online (seen);

alter table public.online enable row level security;
revoke all on public.online from anon, authenticated;

create or replace function public.ping_online(p_visitor uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  h json := nullif(current_setting('request.headers', true), '')::json;
  ip text := coalesce(h->>'cf-connecting-ip', h->>'x-forwarded-for', '');
  v_hash text := encode(sha256(convert_to('osh-drift:' || ip, 'UTF8')), 'hex');
begin
  if p_visitor is null then
    raise exception 'bad_input';
  end if;
  delete from public.online where visitor in (
    select visitor from public.online where seen < now() - interval '2 minutes' for update skip locked);
  -- Не больше 50 посетителей с одного адреса, чтобы счётчик нельзя было накрутить
  if exists (select 1 from public.online where visitor = p_visitor)
     or (select count(*) from public.online where ip_hash = v_hash) < 50 then
    insert into public.online (visitor, ip_hash) values (p_visitor, v_hash)
    on conflict (visitor) do update set seen = now(), ip_hash = excluded.ip_hash;
  end if;
  return (select count(*) from public.online where seen > now() - interval '75 seconds');
end;
$$;

revoke all on function public.ping_online(uuid) from public;
grant execute on function public.ping_online(uuid) to anon, authenticated;


-- Счётчик «играют сейчас» в меню игры: то же самое, но отдельно от посетителей сайта
create table if not exists public.playing (
  visitor uuid primary key,
  ip_hash text not null,
  seen    timestamptz not null default now()
);
create index if not exists playing_seen_idx on public.playing (seen);
create index if not exists playing_ip_idx on public.playing (ip_hash);
alter table public.playing enable row level security;
revoke all on public.playing from anon, authenticated;

create or replace function public.ping_game(p_visitor uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  h json := nullif(current_setting('request.headers', true), '')::json;
  ip text := coalesce(h->>'cf-connecting-ip', h->>'x-forwarded-for', '');
  v_hash text := encode(sha256(convert_to('osh-drift:' || ip, 'UTF8')), 'hex');
begin
  if p_visitor is null then
    raise exception 'bad_input';
  end if;
  delete from public.playing where visitor in (
    select visitor from public.playing where seen < now() - interval '2 minutes' for update skip locked);
  -- Мобильный оператор выпускает много игроков с одного адреса, поэтому предел выше, чем на сайте
  if exists (select 1 from public.playing where visitor = p_visitor)
     or (select count(*) from public.playing where ip_hash = v_hash) < 200 then
    insert into public.playing (visitor, ip_hash) values (p_visitor, v_hash)
    on conflict (visitor) do update set seen = now(), ip_hash = excluded.ip_hash;
  end if;
  return (select count(*) from public.playing where seen > now() - interval '75 seconds');
end;
$$;
revoke all on function public.ping_game(uuid) from public;
grant execute on function public.ping_game(uuid) to anon, authenticated;
