// Run the printed SQL in the new project between the two migrations.
// The corresponding owner must already have a verified Supabase login.
const { OWNER_EMAIL } = process.env;
if (!/^[a-z0-9._+-]+@[a-z0-9.-]+$/i.test(OWNER_EMAIL || "")) throw Error("Set OWNER_EMAIL.");
console.log(`insert into private.gateway(key_digest,owner_email)
select 'pending',lower(email) from auth.users
where lower(email)='${OWNER_EMAIL.toLowerCase()}' and email_confirmed_at is not null;`);
