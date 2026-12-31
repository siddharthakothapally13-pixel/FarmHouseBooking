# Meadow Haven V2 · FarmHouseBooking

Guests can compare four stays, check dates and guest limits, see a nightly estimate and send a booking request. The owner can search reservations, filter by status, read special requests and confirm, decline or cancel stays.

![Farmhouse and pool](Images/download%20%281%29.jpg)

## Run locally

Install Node.js 24 with npm. No additional packages are required.

```sh
git clone https://github.com/siddharthakothapally13-pixel/FarmHouseBooking.git
cd FarmHouseBooking
npm run local
```

On Windows you can also extract the GitHub ZIP and double-click **Start-Windows.cmd**. Leave the terminal open. It prints a temporary local password on each launch.

- [Guest site](http://127.0.0.1:3000/) — choose **Stay Options**, pick a cottage, enter future dates, click **Hold these dates**, then submit sample contact details.
- [Owner dashboard](http://127.0.0.1:3000/owner) — sign in with the local email and password printed in the terminal. Confirm the sample request. Check the same dates again on the guest site to see the conflict.
- [Server health](http://127.0.0.1:3000/api/health) — use this to check whether the server is running.

Opening the HTML directly or using GitHub Pages cannot run the backend. If your browser refuses the connection, check the terminal for startup errors and confirm port 3000 is available.

## Booking rules

1. Checking availability is read-only. **Hold these dates** reserves the selected property for 10 minutes. A countdown runs in the guest form, and the dashboard shows the deadline without guest data. The guest may release early. A same-tab reload restores the hold.
2. Submitting the request consumes the hold and starts a 24-hour host review window. Pending requests block overlapping dates until approved, declined or expired. Older API clients may submit directly if no other hold or request blocks the dates. The server rechecks availability inside the write transaction.
3. Confirmed reservations stay booked until cancelled. Checkout and check-in on the same date are allowed. Keep your MH reference. The host contacts guests manually. No payments or automated booking emails are included.

### Concurrency and expiry

Postgres serializes calendar changes with a per-property transaction advisory lock. A separate GiST exclusion constraint on the property and half-open date range rejects overlapping confirmed rows even from other write paths. SQLite uses immediate write transactions locally. Both use server time for expiry. Inventory is available at the deadline even before housekeeping runs. Expired hold rows are removed on the next hold, and the hosted owner list marks expired requests on read. The dashboard refreshes every 30 seconds while visible.

Prices are sample USD rates. Update the catalogue in `data/stays.json` before launch. Keep property titles stable because the calendar uses them as identifiers. Date validation uses the current UTC day. Replace sample reviews, prices and photos with approved property content before accepting real guests.

## Local storage and commands

SQLite stores local requests under `private/`. The app encrypts guest details with AES-256-GCM. Reference, property, dates, status and creation time remain readable in the database. Local development creates a key beside the database. Keep both files private. Local records are independent of hosted records.

- `npm test` runs isolated tests, including a simulated Supabase transport.
- `npm run build` copies only frontend assets to dist.
- `npm start` runs the standalone server. Its dashboard requires OWNER_EMAIL and a random OWNER_PASSWORD of at least 16 characters. Use `npm run local` to generate temporary credentials instead.
- `npm run bookings -- list` lists local records. Use `show MH-REFERENCE`, `confirm MH-REFERENCE`, `decline MH-REFERENCE` or `cancel MH-REFERENCE` in place of list.

Standalone production requires NODE_ENV=production, TLS_CERT and TLS_KEY paths and a stable 64-hex-character BOOKING_KEY. Use a private persistent BOOKING_DIR. This mode uses direct TLS on port 8443 by default. Its IP limits use the connecting address and reset on restart.

## Hosted version

[Guest site](https://meadow-haven-stays.netlify.app/) · [Owner dashboard](https://meadow-haven-stays.netlify.app/owner)

Netlify builds the frontend from main. A same-origin function serves the catalogue, relays booking requests and sets a secure HTTP-only owner cookie. Supabase Edge Functions handle validation, encryption and owner authentication. Postgres keeps reservations in a private schema. The encryption key is generated inside Supabase Vault. No production booking key belongs in Netlify or Git.

### Reproduce on a new project

1. Create a dedicated Supabase project. Create and verify the owner login in Authentication. Restrict public signup. Run the reservations migration under supabase/migrations.
2. Set OWNER_EMAIL in your terminal and run `node configure-gateway.js`. Run the printed SQL privately. Verify one row was inserted. Apply the vault migration once on this empty database, then apply the timed holds migration. Existing V1 projects need only the timed holds migration. Review pending requests and resolve conflicting confirmed bookings before upgrading. Never rerun initialization on a live project.
3. Deploy the meadow function from the repository root with the Supabase CLI. Public guests use availability and submit routes. Owner operations require an authenticated, active Supabase session with a verified allowlisted email. Keep the server role and Vault permissions restricted.
4. Connect Netlify to main. Use the included netlify.toml and configure SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in production. Redeploy after environment changes. Deploy Edge Function changes separately, including changes to rules.mjs and data/stays.json.
5. Verify /api/health, /booking and /owner with sample data. Confirm that signed-out visitors cannot list requests and verify cancellation and sign-out. Check backup and key recovery before using real customer data.

The Netlify path limits booking and login attempts separately to ten per IP per ten minutes. Use additional upstream abuse controls for a public business. This demo does not collect payment. It uses example property details, photos, prices and reviews.
