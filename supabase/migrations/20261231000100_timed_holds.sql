create extension if not exists btree_gist with schema extensions;
set local search_path = pg_catalog, extensions, public;
alter table private.reservations add column expires_at timestamptz;
alter table private.reservations drop constraint reservations_status_check,
 add constraint reservations_status_check check(status in ('pending','expired','confirmed','declined','cancelled')),
 add constraint confirmed_stay_dates exclude using gist
 (stay with =, daterange(arrival,departure,'[)') with &&) where (status='confirmed');

-- No personal data is stored until the guest submits the form.
create table private.holds(
 token uuid primary key default gen_random_uuid(),
 stay text not null, arrival date not null, departure date not null,
 expires_at timestamptz not null, check(arrival < departure)
);
alter table private.holds enable row level security;
revoke all on private.holds from public,anon,authenticated;
create index holds_expiry on private.holds(expires_at);
create index pending_expiry on private.reservations(expires_at) where status='pending';

create or replace function public.meadow_api(gateway_token text, operation text, payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  host_email text;
  r private.reservations;
  used int;
  decision text;
  h private.holds;
  ts timestamptz;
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
      update private.reservations set status='expired' where status='pending' and expires_at <= clock_timestamp();
      return jsonb_build_object('holds',coalesce((select jsonb_agg(to_jsonb(hh)-'token') from private.holds hh
        where hh.expires_at>clock_timestamp()),'[]'::jsonb),'bookings', coalesce((select jsonb_agg(to_jsonb(x) order by x.created desc)
        from (select * from private.reservations order by created desc, id limit 100 offset greatest(0,(payload->>'offset')::int)) x), '[]'::jsonb));
    end if;
  end if;
  if operation='limit' then
    delete from private.limits where until_at <= now();
    insert into private.limits as l values(payload->>'client',now()+interval '10 minutes',1)
      on conflict (client) do update set attempts=l.attempts+1 returning attempts into used;
    return jsonb_build_object('allowed', used <= 10);
  elsif operation = 'release' then
    delete from private.holds where token=(payload->>'token')::uuid;
    return '{"ok":true}';
  elsif operation in ('availability','hold','submit') then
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
  perform pg_advisory_xact_lock(hashtextextended(r.stay,0));
  ts := clock_timestamp();
  if operation in ('confirm','decline') and r.expires_at <= ts then
    update private.reservations set status='expired' where id=r.id;
    return '{"error":"expired"}';
  end if;
  if operation in ('hold','submit','availability','confirm') then
    if operation='submit' and payload->>'token' is not null then
      select * into h from private.holds where token=(payload->>'token')::uuid
        and stay=r.stay and arrival=r.arrival and departure=r.departure for update;
      if not found or h.expires_at<=clock_timestamp() then return '{"error":"expired"}'; end if;
    end if;
    if exists(select from private.reservations b where b.stay=r.stay and b.id is distinct from r.id
      and (b.status='confirmed' or (b.status='pending' and (b.expires_at is null or b.expires_at>ts)))
      and b.arrival<r.departure and b.departure>r.arrival)
      or exists(select from private.holds a where a.stay=r.stay and a.token is distinct from h.token
      and a.expires_at>ts and a.arrival<r.departure and a.departure>r.arrival) then
      if operation='availability' then return '{"available":false}'; end if;
      return '{"error":"conflict"}';
    end if;
    if operation='availability' then return '{"available":true}'; end if;
  end if;
  if operation='hold' then
    delete from private.holds where expires_at<=ts;
    insert into private.holds(stay,arrival,departure,expires_at)
      values (r.stay,r.arrival,r.departure,ts+interval '10 minutes') returning * into h;
    return jsonb_build_object('token',h.token,'expiresAt',h.expires_at,'serverTime',ts);
  elsif operation='submit' then
    delete from private.holds where token=h.token;
    insert into private.reservations(id,stay,arrival,departure,details,expires_at)
      values(payload->>'id',r.stay,r.arrival,r.departure,payload->>'details',ts+interval '24 hours');
    return jsonb_build_object('booking',jsonb_build_object('id',payload->>'id','status','pending','expiresAt',ts+interval '24 hours'));
  end if;
  decision := case operation when 'confirm' then 'confirmed' when 'decline' then 'declined' else 'cancelled' end;
  update private.reservations set status=decision,expires_at=null where id=r.id;
  return jsonb_build_object('status',decision);
exception when exclusion_violation then
  return '{"error":"conflict"}';
end $$;
