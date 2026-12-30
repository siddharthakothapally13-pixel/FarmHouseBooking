create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table private.gateway (
  singleton boolean primary key default true check (singleton),
  key_digest text not null,
  owner_email text
);
create table private.reservations (
  id text primary key,
  stay text not null,
  arrival date not null,
  departure date not null check (departure > arrival),
  status text not null default 'pending' check (status in ('pending','declined','confirmed','cancelled')),
  created timestamptz not null default now(),
  details text not null
);
create table private.limits (
  client text primary key, until_at timestamptz not null, attempts int not null
);
alter table private.gateway enable row level security;
alter table private.reservations enable row level security;
alter table private.limits enable row level security;
revoke all on all tables in schema private from anon, authenticated, public;
create index on private.reservations(stay,arrival,departure) where status='confirmed';
create index on private.limits(until_at);

-- Every operation requires the server gateway token. Owner actions also require
-- a verified Supabase session matching the private allowlist.
create function public.meadow_api(gateway_token text, operation text, payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  host_email text;
  r private.reservations;
  used int;
  decision text;
begin
  select owner_email into host_email from private.gateway
    where key_digest = encode(sha256(convert_to(gateway_token,'UTF8')),'hex');
  if not found then raise insufficient_privilege; end if;
  if operation in ('list','confirm','decline','cancel','owner') then
    if not exists (select 1 from auth.users u where u.id=auth.uid()
      and u.email_confirmed_at is not null and lower(u.email)=lower(host_email)
      and u.deleted_at is null and (u.banned_until is null or u.banned_until < now())
      and exists (select 1 from auth.sessions s where s.user_id=u.id and s.id::text=auth.jwt()->>'session_id')) then
      return '{"error":"forbidden"}';
    end if;
    if operation='owner' then return '{"ok":true}'; end if;
    if operation='list' then
      return jsonb_build_object('bookings', coalesce((select jsonb_agg(to_jsonb(x) order by x.created desc)
        from (select * from private.reservations order by created desc, id limit 100 offset greatest(0,(payload->>'offset')::int)) x), '[]'::jsonb));
    end if;
  end if;
  if operation='limit' then
    delete from private.limits where until_at <= now();
    insert into private.limits as l values(payload->>'client',now()+interval '10 minutes',1)
      on conflict (client) do update set attempts=l.attempts+1 returning attempts into used;
    return jsonb_build_object('allowed', used <= 10);
  elsif operation in ('availability','submit') then
    r.stay := payload->>'stay';
    r.arrival := (payload->>'arrival')::date;
    r.departure := (payload->>'departure')::date;
  elsif operation in ('confirm','decline','cancel') then
    select * into r from private.reservations where id=payload->>'id' for update;
    if not found or (operation='cancel' and r.status <> 'confirmed') or
      (operation <> 'cancel' and r.status <> 'pending') then return '{"error":"conflict"}'; end if;
  else
    raise invalid_parameter_value;
  end if;
  if operation in ('confirm','submit','availability') then
    perform pg_advisory_xact_lock(hashtextextended(r.stay,0));
    if exists(select 1 from private.reservations b where b.stay=r.stay and b.status='confirmed'
      and b.arrival < r.departure and b.departure > r.arrival) then
      if operation='availability' then return '{"available":false}'; end if;
      return '{"error":"conflict"}';
    end if;
    if operation='availability' then return '{"available":true}'; end if;
  end if;
  if operation='submit' then
    insert into private.reservations(id,stay,arrival,departure,details)
      values(payload->>'id',r.stay,r.arrival,r.departure,payload->>'details');
    return jsonb_build_object('booking',jsonb_build_object('id',payload->>'id','status','pending'));
  end if;
  decision := case operation when 'confirm' then 'confirmed' when 'decline' then 'declined' else 'cancelled' end;
  update private.reservations set status=decision where id=r.id;
  return jsonb_build_object('status',decision);
end $$;
revoke all on function public.meadow_api(text,text,jsonb) from public;
grant execute on function public.meadow_api(text,text,jsonb) to anon, authenticated;
