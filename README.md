# Meadow Haven · FarmHouseBooking

Browse four farmhouse stays, compare nightly prices and amenities, explore the gallery and guest reviews, and send a booking request. Each submission gets a reference number and starts as **pending confirmation**. The demo does not reserve inventory, take payment or send emails.

![Farmhouse and pool at sunset](Images/download%20%281%29.jpg)

## Run locally

Use Node.js 22 or 24 with npm. The app uses built-in Node modules and has no packages to install.

```sh
git clone https://github.com/siddharthakothapally13-pixel/FarmHouseBooking.git
cd FarmHouseBooking
npm start
```

Open [localhost:3000](http://localhost:3000). Set the PORT environment variable to change the port. Use the Node server for the full experience. Opening the HTML directly or hosting on GitHub Pages leaves the API unavailable.

## Try it

1. Open **Stay Options** and search for a cottage.
2. Select **Book Now**, choose your stay and enter a future date, a group size and sample contact details.
3. Submit once and copy the reference number. The server saves requests in `data/bookings.json`, created on first start. Only someone with filesystem access should inspect this file.

## Project guide

The frontend uses HTML, CSS and plain JavaScript. Each page lives in its own folder. Shared styles live in `shared.css`. The Node HTTP server in `server.js` serves pages, assets and JSON endpoints.

| Route | Purpose |
| --- | --- |
| `/`, `/about` | Home and property information |
| `/stays`, `/gallery`, `/reviews` | Browse the catalogue, photos and reviews |
| `/booking` | Submit a request |
| `GET /api/health` | Check the server |
| `GET /api/stays`, `GET /api/gallery`, `GET /api/reviews` | Read public content from the corresponding JSON files in `data/` |
| `POST /api/bookings` | Send JSON with guestName, guestEmail, checkIn (YYYY-MM-DD), guests (1–5 or 6+ as a string), stayType and optional requests |

When changing a stay title in `data/stays.json`, update the dropdown in `BookNow/Button/Button.html` too.

## Data and deployment

Use sample details for testing. The app keeps contact details in plain text on disk. Git ignores the booking file and its temporary copy. There is no public booking list. Never publish the working directory through a separate static file server.

This demo assumes one Node process with writable persistent storage. Before collecting real guest data, add HTTPS, rate limits, restricted database access, a retention policy and availability checks. Verify image usage rights before commercial use.
