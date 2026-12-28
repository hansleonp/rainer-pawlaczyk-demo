-- Anonyme, pro Werk getrennte Merkliste-Statistik.
-- Einmalig im Supabase SQL Editor ausführen. Kein Zugriff auf Kontaktdaten.
begin;
create table if not exists public.work_favorite_signals (
  work_id text not null,
  token uuid not null,
  source text not null check (source in ('live', 'preview')),
  saved_at timestamptz not null default now(),
  primary key (work_id, token, source)
);
alter table public.work_favorite_signals enable row level security;
revoke all on table public.work_favorite_signals from anon, authenticated, public;

-- Keine direkte Tabellenfreigabe. Der Client kann nur ein explizit gemerktes
-- sichtbares Werk mit seinem zufälligen, werkbezogenen Schlüssel markieren/entfernen.
create or replace function public.record_work_favorite(
  p_work_id text, p_token uuid, p_active boolean, p_source text
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_source not in ('live', 'preview') or p_work_id is null or p_token is null or p_active is null then
    raise exception 'Invalid favorite signal' using errcode = '22023';
  end if;
  if p_active then
    if not exists (select 1 from public.works w where w.id::text = p_work_id and w.visible is true) then
      return;
    end if;
    insert into public.work_favorite_signals(work_id, token, source)
    values (p_work_id, p_token, p_source)
    on conflict (work_id, token, source) do nothing;
  else
    delete from public.work_favorite_signals f
    where f.work_id = p_work_id and f.token = p_token and f.source = p_source;
  end if;
end;
$$;
revoke all on function public.record_work_favorite(text,uuid,boolean,text) from public;
grant execute on function public.record_work_favorite(text,uuid,boolean,text) to anon, authenticated;

-- Nur angemeldete Verwaltungsnutzer sehen aggregierte Zahlen, keine Tokens.
create or replace function public.work_favorite_summary(p_source text)
returns table(work_id text, saved_count bigint, last_saved timestamptz)
language sql stable security definer set search_path = '' as $$
  select f.work_id, count(*)::bigint, max(f.saved_at)
  from public.work_favorite_signals f
  join public.works w on w.id::text = f.work_id
  where f.source = p_source and p_source in ('live','preview')
  group by f.work_id
  order by count(*) desc;
$$;
revoke all on function public.work_favorite_summary(text) from public, anon;
grant execute on function public.work_favorite_summary(text) to authenticated;
commit;
