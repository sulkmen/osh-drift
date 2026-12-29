-- Общий чат в игре Osh Drift (Supabase: SQL Editor -> Run)
-- Читают все, пишут только вошедшие через Google. Сообщения живут сутки.
-- Три жалобы скрывают сообщение. Автор игры (admin) удаляет любое сообщение и может закрыть игроку чат.

create table if not exists public.chat_users (
  user_id      uuid primary key references auth.users on delete cascade,
  admin        boolean not null default false,
  banned_until timestamptz
);
create table if not exists public.chat_messages (
  id        bigint generated always as identity primary key,
  user_id   uuid not null references auth.users on delete cascade,
  name      text not null,
  body      text not null,
  at        timestamptz not null default now(),
  hidden_at timestamptz
);
create index if not exists chat_messages_user_idx on public.chat_messages (user_id, at);
create index if not exists chat_messages_at_idx on public.chat_messages (at);
create table if not exists public.chat_reports (
  message_id bigint not null references public.chat_messages on delete cascade,
  user_id    uuid not null references auth.users on delete cascade,
  primary key (message_id, user_id)
);
create index if not exists chat_reports_user_idx on public.chat_reports (user_id);
alter table public.chat_users enable row level security;
alter table public.chat_messages enable row level security;
alter table public.chat_reports enable row level security;
revoke all on public.chat_users, public.chat_messages, public.chat_reports from anon, authenticated;

-- Мат заменяем: первая буква и звёздочки
create or replace function public.chat_clean(p text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  w text; n text; r text := '';
begin
  foreach w in array regexp_split_to_array(p, ' ') loop
    n := regexp_replace(translate(lower(w), 'ёaeopcxykmtbh03@', 'еаеорсхукмтвноза'), '[^[:alnum:]]', '', 'g');
    if n ~ '^(на|по|о|ни|до|за|вы|от|при|а|не)?ху[йеяию]'
       or n ~ '^(за|вы|у|на|по|от|до|под|раз|съ|въ|об|долбо|разъ|при|недо)?еб(а[лнтш]|ан|и|л[аиоя]|н[уиоя]|у[тчщ]|ыв|е[тнм]|ок|о[пш])'
       or n ~ 'пизд' or n ~ '^бля([дт]|$|ха)' or n ~ '^мудак|^мудил|^мудо' or n ~ '^пид[оа]р|^педик' or n ~ '^сук[аиуо]?$|^сучк|^сучар'
       or n ~ '^г[ао]ндон|^шлюх|^проститут|^залуп|^дроч|^шалав|^чмо$|^ублюд|^мраз'
       or n ~ '^с[иы]кт|^с[иы]г[еи]й|^с[иы]г[еи]м|^с[иы]гип|^с[иы]кей|^кота[кг]|^котог|^котунд?у?$|^көт([үо]|$)'
       or n ~ '^жалап|^жалеп|^энеңди|^эненди|^амыңды|^амынды|^аминди|^джалап|д[оа]лба?[йо]*[её]б'
       or lower(w) ~ '(fuck|bitch|nigg|pussy)|^(shit|cunt|dick|suka|blya|blyat|siktir|sikt)' then
      w := left(w, 1) || '***';
    end if;
    r := r || case when r = '' then '' else ' ' end || w;
  end loop;
  return r;
end;
$$;

create or replace function public.get_chat(p_after bigint default 0) returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'm', coalesce((select json_agg(x order by x.i) from (
        select c.id as i, c.name as n, lpad((hashtext(c.user_id::text) & 8191)::text, 4, '0') as g, c.body as t,
               coalesce(u.admin, false) as a, c.user_id is not distinct from auth.uid() as me, extract(epoch from c.at)::bigint as d
        from public.chat_messages c left join public.chat_users u using (user_id)
        where c.id > coalesce(p_after, 0) and c.hidden_at is null and c.at > now() - interval '1 day'
        order by c.id desc limit 50) x), '[]'::json),
    'x', coalesce((select json_agg(id) from public.chat_messages where id <= p_after and hidden_at > now() - interval '5 minutes'), '[]'::json),
    'a', coalesce((select admin from public.chat_users where user_id = auth.uid()), false));
$$;

create or replace function public.send_chat(p_name text, p_body text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '[[:space:][:cntrl:]]+', ' ', 'g'));
  v_body text := btrim(regexp_replace(coalesce(p_body, ''), '[[:space:][:cntrl:]]+', ' ', 'g'));
  v_admin boolean; v_ban timestamptz; v_id bigint;
begin
  if v_me is null then return json_build_object('error', 'login'); end if;
  -- По одному сообщению игрока за раз, иначе ограничения можно обойти
  perform pg_advisory_xact_lock(hashtextextended('osh-chat:' || v_me::text, 0));
  select admin, banned_until into v_admin, v_ban from public.chat_users where user_id = v_me;
  v_admin := coalesce(v_admin, false);
  if v_ban > now() then return json_build_object('error', 'ban'); end if;
  if v_body = '' or char_length(v_body) > 200 then return json_build_object('error', 'text'); end if;
  if char_length(v_name) not between 2 and 24 then return json_build_object('error', 'name'); end if;
  if not v_admin then
    if lower(v_name) ~ '(isakov ?games|исаков ?геймс|admin|админ|moder|модер|support|поддержк|osh ?drift|ош ?дрифт)' then
      return json_build_object('error', 'name'); end if;
    if (v_name || ' ' || v_body) ~* '(https?:|www\.|t\.me|wa\.me|\w\.(com|ru|kg|kz|net|org|me|gg|io|link|site|xyz)\M)' or v_body ~ '@\w{4,}' then
      return json_build_object('error', 'link'); end if;
    if (v_name || ' ' || v_body) ~ '(\d[ ()+.\-]*){9,}' then return json_build_object('error', 'phone'); end if;
    if exists (select 1 from public.chat_messages where user_id = v_me and at > now() - interval '3 seconds')
       or (select count(*) from public.chat_messages where user_id = v_me and at > now() - interval '2 minutes') >= 15 then
      return json_build_object('error', 'slow'); end if;
    if exists (select 1 from public.chat_messages where user_id = v_me and at > now() - interval '1 minute' and body = public.chat_clean(v_body)) then
      return json_build_object('error', 'same'); end if;
  end if;
  delete from public.chat_messages where at < now() - interval '1 day';
  insert into public.chat_messages (user_id, name, body) values (v_me, public.chat_clean(v_name), public.chat_clean(v_body)) returning id into v_id;
  return json_build_object('ok', true, 'id', v_id);
end;
$$;

create or replace function public.report_chat(p_id bigint) returns json
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return json_build_object('error', 'login'); end if;
  if (select count(*) from public.chat_reports where user_id = auth.uid()) >= 30 then return json_build_object('error', 'slow'); end if;
  insert into public.chat_reports (message_id, user_id)
    select id, auth.uid() from public.chat_messages where id = p_id and user_id <> auth.uid() on conflict do nothing;
  update public.chat_messages c set hidden_at = now() where c.id = p_id and c.hidden_at is null
    and (select count(*) from public.chat_reports r where r.message_id = p_id) >= 3
    and not exists (select 1 from public.chat_users u where u.user_id = c.user_id and u.admin);
  return json_build_object('ok', true);
end;
$$;

-- Своё сообщение удаляет сам игрок, любое удаляет автор игры. p_ban: ещё и закрыть игроку чат на сутки
create or replace function public.delete_chat(p_id bigint, p_ban boolean default false) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_admin boolean := coalesce((select admin from public.chat_users where user_id = auth.uid()), false);
  v_who uuid := (select user_id from public.chat_messages where id = p_id);
begin
  if auth.uid() is null or v_who is null or (v_who <> auth.uid() and not v_admin) then return json_build_object('error', 'no'); end if;
  if p_ban and v_admin and v_who <> auth.uid() then
    insert into public.chat_users (user_id, banned_until) values (v_who, now() + interval '1 day')
      on conflict (user_id) do update set banned_until = excluded.banned_until;
    update public.chat_messages set hidden_at = now() where user_id = v_who and hidden_at is null;
  end if;
  update public.chat_messages set hidden_at = now() where id = p_id and hidden_at is null;
  return json_build_object('ok', true);
end;
$$;

revoke all on function public.chat_clean(text), public.get_chat(bigint), public.send_chat(text, text), public.report_chat(bigint), public.delete_chat(bigint, boolean) from public, anon, authenticated;
grant execute on function public.get_chat(bigint) to anon, authenticated;
grant execute on function public.send_chat(text, text), public.report_chat(bigint), public.delete_chat(bigint, boolean) to authenticated;
