const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");

const ROOT_DIR = __dirname;
const DATA_DIR = path.join(ROOT_DIR, "data");
const PORT = Number(process.env.PORT || 3000);

const PAGE_ROUTES = new Map([
    ["/", "Home/Homepage.html"],
    ["/home", "Home/Homepage.html"],
    ["/about", "About/About.html"],
    ["/stays", "BookNow/Book.html"],
    ["/gallery", "Gallery/Gallery.html"],
    ["/reviews", "Reviews/Reviews.html"],
    ["/booking", "BookNow/Button/Button.html"]
]);

const DATA_FILES = {
    stays: "stays.json",
    reviews: "reviews.json",
    gallery: "gallery.json",
    bookings: "bookings.json"
};

const MIME_TYPES = {
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".webp": "image/webp"
};

function sendJson(response, statusCode, payload) {
    response.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify(payload, null, 2));
}

function sendText(response, statusCode, message) {
    response.writeHead(statusCode, { "Content-Type": "text/plain; charset=utf-8" });
    response.end(message);
}

function resolveWorkspaceFile(requestPath) {
    const file = decodeURIComponent(requestPath).slice(1);
    if (file === "shared.css" || file === "index.html" ||
        /^(?:Home|About|Gallery|Reviews|BookNow(?:\/Button)?)\/[\w-]+\.(?:html|css|js)$/.test(file) ||
        /^Images\/[\w ()-]+\.jpg$/.test(file)) {
        return path.join(ROOT_DIR, file);
    }
    return null;
}

async function serveFile(response, filePath) {
    const extension = path.extname(filePath).toLowerCase();
    const mimeType = MIME_TYPES[extension] || "application/octet-stream";
    const fileContents = await fs.readFile(filePath);

    response.writeHead(200, { "Content-Type": mimeType });
    response.end(fileContents);
}

async function readDataFile(fileName) {
    const filePath = path.join(DATA_DIR, fileName);
    const fileContents = await fs.readFile(filePath, "utf8");
    return JSON.parse(fileContents);
}

// Serialize updates within this single Node process.
let pendingWrite = Promise.resolve();
function saveBooking(record) {
    const write = pendingWrite.then(async () => {
        const records = await readDataFile(DATA_FILES.bookings);
        records.push(record);
        const target = path.join(DATA_DIR, DATA_FILES.bookings);
        await fs.writeFile(target + ".tmp", JSON.stringify(records, null, 2), { mode: 0o600 });
        await fs.rename(target + ".tmp", target);
    });
    pendingWrite = write.catch(() => {});
    return write;
}

async function parseJsonBody(request) {
    return new Promise((resolve, reject) => {
        let rawBody = "";
        request.setEncoding("utf8");

        request.on("data", (chunk) => {
            rawBody += chunk;

            if (rawBody.length > 16384) {
                reject(new Error("Request body is too large."));
                rawBody = "";
            }
        });

        request.on("end", () => {
            if (!rawBody) {
                resolve({});
                return;
            }

            try {
                resolve(JSON.parse(rawBody));
            } catch (error) {
                reject(new Error("Invalid JSON payload."));
            }
        });

        request.on("error", reject);
    });
}

async function validateBooking(payload) {
    const invalid = { isValid: false, message: "Check your name, email, date, group size and stay option." };
    if (!payload || typeof payload !== "object" ||
        Object.values(payload).some(value => typeof value !== "string")) return invalid;
    const booking = {
        guestName: String(payload.guestName || "").trim(),
        guestEmail: String(payload.guestEmail || "").trim(),
        checkIn: String(payload.checkIn || "").trim(),
        guests: String(payload.guests || "").trim(),
        stayType: String(payload.stayType || "").trim(),
        requests: String(payload.requests || "").trim()
    };

    if (!booking.guestName || !booking.guestEmail || !booking.checkIn || !booking.guests || !booking.stayType) {
        return { isValid: false, message: "Please fill in all required booking fields." };
    }

    const date = new Date(booking.checkIn);
    if (booking.guestName.length > 100 || booking.guestEmail.length > 254 ||
        !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(booking.guestEmail) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(booking.checkIn) || isNaN(date.getTime()) ||
        date.toISOString().slice(0, 10) !== booking.checkIn ||
        booking.checkIn < new Date().toISOString().slice(0, 10) ||
        !["1","2","3","4","5","6+"].includes(booking.guests) ||
        booking.requests.length > 2000 ||
        !(await readDataFile(DATA_FILES.stays)).some(stay => stay.title === booking.stayType)) return invalid;
    return { isValid: true, booking };
}

function publicBookingView(booking) {
    return {
        id: booking.id,
        guestName: booking.guestName,
        checkIn: booking.checkIn,
        guests: booking.guests,
        stayType: booking.stayType,
        status: booking.status,
        createdAt: booking.createdAt
    };
}

async function handleApiRequest(request, response, url) {
    if (request.method === "GET" && url.pathname === "/api/health") {
        sendJson(response, 200, { status: "ok", service: "meadow-haven-api" });
        return true;
    }

    if (request.method === "GET" && url.pathname === "/api/stays") {
        const stays = await readDataFile(DATA_FILES.stays);
        sendJson(response, 200, { stays });
        return true;
    }

    if (request.method === "GET" && url.pathname === "/api/reviews") {
        const reviews = await readDataFile(DATA_FILES.reviews);
        sendJson(response, 200, { reviews });
        return true;
    }

    if (request.method === "GET" && url.pathname === "/api/gallery") {
        const gallery = await readDataFile(DATA_FILES.gallery);
        sendJson(response, 200, { gallery });
        return true;
    }

    if (request.method === "POST" && url.pathname === "/api/bookings") {
        if (request.headers["content-type"]?.split(";")[0].trim() !== "application/json") {
            sendJson(response, 415, { error: "Expected JSON." });
            return true;
        }
        let payload;
        try {
            payload = await parseJsonBody(request);
        } catch {
            sendJson(response, 400, { error: "Invalid or oversized JSON." });
            return true;
        }
        const { isValid, message, booking } = await validateBooking(payload);

        if (!isValid) {
            sendJson(response, 400, { error: message });
            return true;
        }


        const bookingRecord = {
            id: "MH-" + require("node:crypto").randomUUID(),
            guestName: booking.guestName,
            guestEmail: booking.guestEmail,
            checkIn: booking.checkIn,
            guests: booking.guests,
            stayType: booking.stayType,
            requests: booking.requests,
            status: "pending confirmation",
            createdAt: new Date().toISOString()
        };

        await saveBooking(bookingRecord);

        sendJson(response, 201, {
            message: "Booking saved successfully.",
            booking: publicBookingView(bookingRecord)
        });
        return true;
    }

    return false;
}

async function ensureDataFiles() {
    await fs.mkdir(DATA_DIR, { recursive: true });

    await fs.appendFile(path.join(DATA_DIR, DATA_FILES.bookings), "", { mode: 0o600 });
    const target = path.join(DATA_DIR, DATA_FILES.bookings);
    if ((await fs.stat(target)).size === 0) await fs.writeFile(target, "[]");
}

const server = http.createServer(async (request, response) => {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
        const url = new URL(request.url, "http://localhost");
        if (url.pathname.startsWith("/api/")) {
            const handled = await handleApiRequest(request, response, url);

            if (!handled) {
                sendJson(response, 404, { error: "API route not found." });
            }

            return;
        }

        if (PAGE_ROUTES.has(url.pathname)) {
            response.writeHead(302, { Location: "/" + PAGE_ROUTES.get(url.pathname) });
            response.end();
            return;
        }

        const staticFilePath = resolveWorkspaceFile(url.pathname);

        if (!staticFilePath) {
            sendText(response, 404, "Not found.");
            return;
        }

        const stats = await fs.stat(staticFilePath).catch(() => null);

        if (!stats || !stats.isFile()) {
            sendText(response, 404, "Not found.");
            return;
        }

        await serveFile(response, staticFilePath);
    } catch (error) {
        console.error(error);
        sendJson(response, 500, { error: "Something went wrong on the server." });
    }
});

ensureDataFiles()
    .then(() => {
        server.listen(PORT, () => {
            console.log(`Meadow Haven server running at http://localhost:${PORT}`);
        });
    })
    .catch((error) => {
        console.error("Failed to prepare data files.", error);
        process.exit(1);
    });
