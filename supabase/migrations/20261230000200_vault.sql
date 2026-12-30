-- The encryption key is generated inside Postgres and never sent to the web host.
do $$
declare k text;
begin
  if exists (select from private.reservations) then raise exception 'Migrate existing encrypted bookings before switching keys'; end if;
  k := encode(extensions.gen_random_bytes(32),'hex');
  perform vault.create_secret(k,'meadow_booking_key');
  update private.gateway set key_digest = encode(sha256(convert_to(
    encode(extensions.hmac(convert_to('gateway','UTF8'),decode(k,'hex'),'sha256'),'hex'),'UTF8')),'hex');
end $$;
create function public.meadow_key() returns text language sql security definer set search_path=''
as $$ select decrypted_secret from vault.decrypted_secrets where name='meadow_booking_key' $$;
revoke all on function public.meadow_key() from public,anon,authenticated;
grant execute on function public.meadow_key() to service_role;
revoke execute on function public.meadow_api(text,text,jsonb) from anon;
grant execute on function public.meadow_api(text,text,jsonb) to service_role;
