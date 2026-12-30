# Meadow Haven · FarmHouseBooking

Browse four farmhouse stays, search by amenity, view photos and reviews, and request dates. A guest receives a reference immediately. The owner reviews each request privately and contacts the guest manually. No payment processing or automated email is included.

![Farmhouse and pool at sunset](Images/download%20%281%29.jpg)

## Run on your computer

Use Node.js 24 with npm. The app uses built-in modules including SQLite, so there are no packages to install.

```sh
git clone https://github.com/siddharthakothapally13-pixel/FarmHouseBooking.git
cd FarmHouseBooking
npm test
npm start
```

Open [127.0.0.1:3000](http://127.0.0.1:3000). Local HTTP listens only on the loopback interface. Use the Node server because GitHub Pages and plain HTML previews cannot run the booking API.

1. Open **Stay Options**, search for Palm Grove and select **Book Now**.
2. Enter sample contact details, future arrival and departure dates, and up to two guests. Submit and save the full MH reference.
3. Open a second terminal in the same directory. Run the owner commands below using the actual reference in place of MH-REFERENCE.

## Manage bookings

```sh
npm run bookings -- list
npm run bookings -- show MH-REFERENCE
npm run bookings -- confirm MH-REFERENCE
```

Use `decline` instead of `confirm` to reject a pending request. Use `cancel` to release a confirmed stay. The list shows dates and status. The show command reveals private guest details, so use a trusted terminal. There is no public booking list or web admin endpoint.

Pending requests can overlap. SQLite checks dates inside a write transaction when confirming a stay. Once confirmed, overlapping requests for that property cannot be submitted or confirmed. A new guest may arrive on the previous guest's checkout date. Keep property titles stable because the calendar uses them as identifiers.

## How it works

- **Frontend** — HTML, CSS and JavaScript in Home, About, Gallery, Reviews and BookNow. The form reads stay limits and prices from `data/stays.json`.
- **Server** — `server.js` serves pages and validates requests. `transport.js` handles HTTPS and rate limits. `store.js` manages SQLite and owner commands.
- **Tests** — `npm test` uses temporary databases. It covers persistence, encryption key checks, conflicting dates, cancellation, private routes, input limits, throttling and production startup requirements.

| Endpoint | Purpose |
| --- | --- |
| GET /api/health | Server health |
| GET /api/stays, /api/gallery, /api/reviews | Public catalogue content |
| POST /api/bookings | Submit JSON and receive a pending reference |

Send guestName, guestEmail, checkIn, checkOut, guests and stayType as strings. The requests field is optional. Use YYYY-MM-DD dates and the exact stay title. Arrival is checked against the current UTC date. The API returns 201 for a saved request, 409 for booked dates and 429 with Retry-After when throttled.

## Storage and privacy

The default directory is `private/`. The SQLite file stores the reference, property, dates, creation time and status in clear text. Guest name, email, group size and special requests are encrypted together using AES-256-GCM. Development generates a local key beside the database. Use sample data locally. The old JSON booking file is ignored and never imported automatically.

## HTTPS deployment

Use one Node process with direct TLS connections and a persistent local volume. Configure these environment variables through your hosting service before running `npm start`.

| Variable | Value |
| --- | --- |
| NODE_ENV | production |
| BOOKING_DIR | Absolute path to a private persistent directory outside the checkout |
| BOOKING_KEY | Stable 32-byte random secret encoded as 64 hex characters |
| TLS_CERT | Path to the PEM certificate chain for your domain |
| TLS_KEY | Path to the matching PEM private key |
| PORT | HTTPS port, default 8443 |

Generate the booking key once with `openssl rand -hex 32` in a private terminal. Keep it in a secret manager and back it up separately from the database. Use the same environment for owner commands. Losing the key prevents access to stored guest details. Never commit keys or serve the project directory through a static host.

Production listens on all IPv4 interfaces and requires TLS and an explicit booking key. Arrange certificate renewal and restart the service after renewal. Verify HTTPS on your domain before taking requests. Restrict disk access to the service account, test backup recovery and set a guest data retention policy.

Limits are 240 requests per minute and 10 booking attempts per 10 minutes per connection IP. Counters reset on restart. Forwarded headers are ignored. A reverse proxy would share one quota across visitors unless you configure trusted client address handling or move throttling to the proxy. Multi-instance deployments require shared storage and shared limits.
