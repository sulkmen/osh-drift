-- Оценки и отзывы для сайта Osh Drift (Supabase: SQL Editor -> Run)
-- Звёзды учитываются сразу. Текст отзыва виден на сайте после того,
-- как в таблице reviews поставлена галочка approved.

create table if not exists public.reviews (
  id         uuid primary key default gen_random_uuid(),
  device     uuid not null unique,
  stars      smallint not null check (stars between 1 and 5),
  name       text not null default '' check (char_length(name) <= 40),
  body       text not null default '' check (char_length(body) <= 500),
  approved   boolean not null default false,
  created_at timestamptz not null default now()
);

-- Защита от накрутки: зашифрованные адреса, хранятся около часа
create table if not exists public.review_hits (
  ip_hash text not null,
  at      timestamptz not null default now()
);

-- Прямого доступа к таблицам с сайта нет, только через функции ниже
alter table public.reviews enable row level security;
alter table public.review_hits enable row level security;
revoke all on public.reviews, public.review_hits from anon, authenticated;

create or replace function public.get_reviews() returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'total', (select count(*) from public.reviews),
    'average', (select round(avg(stars), 1) from public.reviews),
    'counts', (select json_agg((select count(*) from public.reviews r where r.stars = s) order by s)
               from generate_series(1, 5) s),
    'items', coalesce((select json_agg(x) from (
        select name, stars, body, created_at from public.reviews
        where approved and body <> '' order by created_at desc limit 30) x), '[]'::json)
  );
$$;

create or replace function public.submit_review(p_device uuid, p_stars int, p_name text, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  h json := nullif(current_setting('request.headers', true), '')::json;
  ip text := coalesce(h->>'cf-connecting-ip', h->>'x-forwarded-for', '');
  v_hash text := encode(sha256(convert_to('osh-drift:' || ip, 'UTF8')), 'hex');
  v_name text := btrim(coalesce(p_name, ''));
  v_body text := btrim(coalesce(p_body, ''));
begin
  if p_device is null or p_stars is null or p_stars not between 1 and 5
     or char_length(v_name) > 40 or char_length(v_body) > 500 then
    raise exception 'bad_input';
  end if;
  delete from public.review_hits where at < now() - interval '1 hour';
  if (select count(*) from public.review_hits where ip_hash = v_hash) >= 30 then
    raise exception 'too_many';
  end if;
  insert into public.review_hits (ip_hash) values (v_hash);
  insert into public.reviews as r (device, stars, name, body)
  values (p_device, p_stars, v_name, v_body)
  on conflict (device) do update set
    stars = excluded.stars, name = excluded.name, body = excluded.body,
    approved = r.approved and r.name = excluded.name and r.body = excluded.body;
end;
$$;

revoke all on function public.get_reviews() from public;
revoke all on function public.submit_review(uuid, int, text, text) from public;
grant execute on function public.get_reviews() to anon, authenticated;
grant execute on function public.submit_review(uuid, int, text, text) to anon, authenticated;
