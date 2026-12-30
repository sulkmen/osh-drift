-- Покупка золота через Finik. Прямого доступа к таблицам нет ни у кого, только через функции ниже.
create table public.shop_packs (
  id text primary key, gold integer not null check (gold > 0), price integer not null check (price > 0)
);
insert into public.shop_packs values
  ('cash_50',50,85),('cash_120',120,175),('cash_250',250,350),('cash_500',500,700),('cash_1200',1200,1300),('cash_2500',2500,2600);

create table public.shop_state (one boolean primary key default true check (one), open boolean not null default false);
insert into public.shop_state default values;

create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  n bigint generated always as identity unique,          -- по этому номеру игра помнит, что уже зачислила
  user_id uuid references auth.users(id) on delete set null,
  pack text not null, gold integer not null, price integer not null,
  mode text not null check (mode in ('beta','prod')),
  status text not null default 'new' check (status in ('new','failed','paid','check','refunded')),
  transaction_id text unique, note text,
  created_at timestamptz not null default now(), paid_at timestamptz
);
create index purchases_user on public.purchases (user_id, created_at desc);

alter table public.shop_packs enable row level security;
alter table public.shop_state enable row level security;
alter table public.purchases enable row level security;
revoke all on public.shop_packs, public.shop_state, public.purchases from anon, authenticated;

-- Открыт ли магазин, цены и оплаченные покупки вошедшего игрока
create function public.shop_info() returns json language sql stable security definer set search_path to '' as $$
  select json_build_object(
    'open', (select s.open from public.shop_state s),
    'packs', (select json_agg(json_build_object('id', k.id, 'gold', k.gold, 'price', k.price) order by k.price) from public.shop_packs k),
    'paid', coalesce((select json_agg(json_build_array(p.n, p.gold) order by p.n) from public.purchases p
                      where p.user_id = (select auth.uid()) and p.status = 'paid'), '[]'::json));
$$;

-- Новый заказ. Цену берём из таблицы, из браузера она не приходит
create function public.shop_start(p_user uuid, p_pack text, p_mode text, p_tester boolean) returns json
language plpgsql security definer set search_path to '' as $$
declare k public.shop_packs; r public.purchases;
begin
  if not p_tester and (p_mode <> 'prod' or not (select s.open from public.shop_state s)) then return json_build_object('error', 'closed'); end if;
  select * into k from public.shop_packs where id = p_pack;
  if not found then return json_build_object('error', 'pack'); end if;
  if (select count(*) from public.purchases where user_id = p_user and created_at > now() - interval '10 minutes') >= 10 then
    return json_build_object('error', 'often'); end if;
  insert into public.purchases (user_id, pack, gold, price, mode) values (p_user, k.id, k.gold, k.price, p_mode) returning * into r;
  return json_build_object('id', r.id, 'gold', r.gold, 'price', r.price);
end $$;

create function public.shop_failed(p_id uuid, p_note text) returns void language sql security definer set search_path to '' as $$
  update public.purchases set status = 'failed', note = left(p_note, 300) where id = p_id and status = 'new';
$$;

-- Finik подтвердил оплату. Повторный вызов ничего не меняет
create function public.shop_paid(p_id uuid, p_tx text, p_amount numeric, p_mode text, p_account_ok boolean) returns text
language plpgsql security definer set search_path to '' as $$
declare r public.purchases; good boolean;
begin
  select * into r from public.purchases where id = p_id for update;
  if not found then return 'unknown'; end if;
  if r.status in ('paid','refunded') then return 'repeat'; end if;
  good := p_account_ok and p_mode = r.mode and p_amount >= r.price and coalesce(p_tx, '') <> '';
  -- Чужой счёт: заказ не трогаем, иначе посторонний мог бы испортить настоящую оплату
  if not p_account_ok then update public.purchases set note = 'webhook: другой счёт' where id = p_id; return 'account'; end if;
  update public.purchases set status = case when good then 'paid' else 'check' end, transaction_id = nullif(p_tx, ''),
    paid_at = now(), note = case when good then null else format('сумма %s, режим %s', p_amount, p_mode) end where id = p_id;
  return case when good then 'paid' else 'check' end;
end $$;

revoke all on function public.shop_info() from public;
grant execute on function public.shop_info() to anon, authenticated;
revoke all on function public.shop_start(uuid, text, text, boolean), public.shop_failed(uuid, text), public.shop_paid(uuid, text, numeric, text, boolean) from public, anon, authenticated;
grant execute on function public.shop_start(uuid, text, text, boolean), public.shop_failed(uuid, text), public.shop_paid(uuid, text, numeric, text, boolean) to service_role;
