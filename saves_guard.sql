-- Osh Drift: защита облачных сохранений. Применять только после разрешения автора.
-- Клиенту не верим: золото не больше купленного, монеты и уровень растут не быстрее, чем это возможно в игре.
-- Лишнее не принимается, запись при этом проходит, поэтому честный игрок ничего не заметит и лишних запросов нет.
-- Уже накопленные балансы, машины и предметы не меняются.

alter table public.saves add column if not exists coin_room integer not null default 100000;   -- сколько монет ещё можно прибавить сейчас
alter table public.saves add column if not exists level_room integer not null default 25;

-- Одно целое число из сохранения. Нет строки, две строки или не число: сохранение подделано
create or replace function public.save_number(p_data text, p_key text) returns bigint
language plpgsql immutable set search_path to '' as $$
declare v text[];
begin
  select array_agg(m[1]) into v from regexp_matches(E'\n' || p_data, E'\n[ \t\r]*"?' || p_key || E'"?[ \t]*=[ \t]*([^\n\r]*)', 'g') m;
  if v is null or array_length(v, 1) <> 1 or v[1] !~ '^-?[0-9]{1,12}$' then raise exception 'bad save' using errcode = '22023'; end if;
  return v[1]::bigint;
end $$;
revoke all on function public.save_number(text, text) from public, anon, authenticated;

create or replace function public.put_save(p_data text, p_rev integer) returns json
language plpgsql security definer set search_path to '' as $$
declare
  uid uuid := auth.uid(); r integer; s public.saves; d text := p_data;
  hours numeric; coin_max integer := 100000; level_max integer := 25;      -- запас на долгую игру без интернета
  c bigint; g bigint; l bigint; c0 bigint := 2500; g0 bigint := 0; l0 bigint := 1; paid bigint; c1 bigint; g1 bigint; l1 bigint;
begin
  if uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if p_data is null or octet_length(p_data) not between 1 and 60000 then raise exception 'bad save' using errcode = '22023'; end if;
  perform set_config('synchronous_commit', 'off', true);
  c := public.save_number(d, 'coins'); g := public.save_number(d, 'gold'); l := public.save_number(d, 'level');
  select * into s from public.saves where user_id = uid for update;
  if found then
    if s.rev is distinct from p_rev then return json_build_object('ok', false, 'rev', s.rev); end if;
    c0 := public.save_number(s.data, 'coins'); g0 := public.save_number(s.data, 'gold'); l0 := public.save_number(s.data, 'level');
    hours := greatest(0, extract(epoch from now() - s.updated_at) / 3600.0);
    coin_max := least(coin_max, s.coin_room + floor(least(hours, 24) * 45000))::integer;
    level_max := least(level_max, s.level_room + floor(least(hours, 24) * 8))::integer;
  end if;
  g1 := g;
  if g > g0 then
    select coalesce(sum(p.gold), 0) into paid from public.purchases p where p.user_id = uid and p.status = 'paid';
    g1 := least(g, greatest(g0, paid));
  end if;
  c1 := least(c, greatest(c0, 0) + coin_max); l1 := least(l, l0 + level_max);
  if c1 <> c then d := regexp_replace(d, E'(^|\n)([ \t]*"?coins"?[ \t]*=[ \t]*)[^\n\r]*', E'\\1\\2' || c1); end if;
  if g1 <> g then d := regexp_replace(d, E'(^|\n)([ \t]*"?gold"?[ \t]*=[ \t]*)[^\n\r]*', E'\\1\\2' || g1); end if;
  if l1 <> l then d := regexp_replace(d, E'(^|\n)([ \t]*"?level"?[ \t]*=[ \t]*)[^\n\r]*', E'\\1\\2' || l1); end if;
  coin_max := coin_max - greatest(0, c1 - c0)::integer; level_max := level_max - greatest(0, l1 - l0)::integer;
  if s.user_id is null then
    insert into public.saves (user_id, data, coin_room, level_room) values (uid, d, coin_max, level_max) on conflict (user_id) do nothing returning rev into r;
  else
    update public.saves set data = d, rev = rev + 1, updated_at = now(), coin_room = coin_max, level_room = level_max where user_id = uid returning rev into r;
  end if;
  return json_build_object('ok', r is not null, 'rev', coalesce(r, (select q.rev from public.saves q where q.user_id = uid)));
end $$;
