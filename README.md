# Meadow Haven · FarmHouseBooking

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

- [Guest site](http://127.0.0.1:3000/) — choose **Stay Options**, pick a cottage, enter future dates and submit sample contact details.
- [Owner dashboard](http://127.0.0.1:3000/owner) — sign in with the local email and password printed in the terminal. Confirm the sample request. Check the same dates again on the guest site to see the conflict.
- [Server health](http://127.0.0.1:3000/api/health) — use this to check whether the server is running.

Opening the HTML directly or using GitHub Pages cannot run the backend. If your browser refuses the connection, check the terminal for startup errors and confirm port 3000 is available.

## Booking rules

Requests start as **pending**. A pending request does not hold dates. An owner can confirm only one overlapping stay per property. A new guest can arrive on checkout day. Cancelling a confirmed booking releases the dates. Guests should keep their MH reference. Contact them manually after reviewing the request. This version has no payments or automated email.

Prices are sample USD rates. Update the catalogue in `data/stays.json` before launch. Keep property titles stable because the calendar uses them as identifiers. Date validation uses the current UTC day. Replace sample reviews, prices and photos with approved property content before accepting real guests.

## Local storage and commands

SQLite stores local requests under `private/`. The app encrypts guest details with AES-256-GCM. Reference, property, dates, status and creation time remain readable in the database. Local development creates a key beside the database. Keep both files private. Local records are independent of hosted records.

- `npm test` runs isolated tests, including a simulated Supabase transport.
- `npm run build` copies only frontend assets to dist.
- `npm start` runs the standalone server. Its dashboard requires OWNER_EMAIL and a random OWNER_PASSWORD of at least 16 characters. Use `npm run local` to generate temporary credentials instead.
- `npm run bookings -- list` lists local records. Use `show MH-REFERENCE`, `confirm MH-REFERENCE`, `decline MH-REFERENCE` or `cancel MH-REFERENCE` in place of list.

Standalone production requires NODE_ENV=production, TLS_CERT and TLS_KEY paths and a stable 64-hex-character BOOKING_KEY. Use a private persistent BOOKING_DIR. This mode uses direct TLS on port 8443 by default. Its IP limits use the connecting address and reset on restart.

## Netlify and Supabase setup

The hosted path runs a Netlify Function at /api/* and uses Supabase Postgres and Auth. The Node server and SQLite files are excluded from the public build.

1. Create a dedicated Supabase project. Run the SQL file in `supabase/migrations/` once in its SQL editor. Tables live in a private schema. The gateway checks a server token for every operation and verifies the owner session for dashboard operations.
2. Create the owner in Supabase Authentication using an email you control and a unique password. Verify the email and disable public signups. There is no guest account requirement.
3. Generate one stable 32-byte secret using `openssl rand -hex 32`. Keep it in a secret manager. Set BOOKING_KEY and OWNER_EMAIL in a trusted local shell, run `node configure-gateway.js` and execute the printed insert once in the SQL editor. Keep the output private.
4. Import the repository on Netlify using main and the included netlify.toml. Configure SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and the same BOOKING_KEY as production function environment variables. Keep BOOKING_KEY secret and out of preview deployments, source and browser code. Redeploy after configuring.
5. Verify /api/health, /booking and /owner with sample data. Check that signed-out visitors cannot list requests. Verify confirmation, conflicts, cancellation and sign-out. Test database and key recovery separately. Losing the key prevents recovery of guest details.

The hosted API limits login and booking attempts separately to ten per IP per ten minutes. Protect the hosting account and restrict access to secrets and deploys. Define a data retention policy and monitor usage before opening to customers.
