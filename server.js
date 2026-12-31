const { validateBooking, dateRange } = require("./rules");
const { listen, limiter } = require("./transport");
const { submit, occupied, hold, release } = require("./store");
const allowRequest = limiter(240, 60000);
const allowBooking = limiter(10, 600000);
const fs = require("node:fs/promises");
const path = require("node:path");

const ROOT_DIR = __dirname;
const DATA_DIR = path.join(ROOT_DIR, "data");

const PAGE_ROUTES = new Map([
    ["/", "Home/Homepage.html"],
    ["/owner", "Owner/index.html"],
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
    gallery: "gallery.json"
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
        /^(?:Home|Owner|About|Gallery|Reviews|BookNow(?:\/Button)?)\/[\w-]+\.(?:html|css|js)$/.test(file) ||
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

async function parseJsonBody(request) {
    const chunks = [];
    let size = 0;
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > 16384) {
            request.resume();
            throw new RangeError("Request too large.");
        }
        chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function handleApiRequest(request, response, url) {
    if (request.method === "GET" && url.pathname === "/api/availability") {
        const range = dateRange(Object.fromEntries(url.searchParams));
        if (!range) sendJson(response, 400, { error: "Check dates and minimum stay." });
        else sendJson(response, 200, { available: !occupied(range.stay.title, range.checkIn, range.checkOut) });
        return true;
    }
    if (url.pathname.startsWith("/api/owner/")) {
        await require("./local-owner")(request, response, url.pathname.slice("/api/owner/".length), parseJsonBody, sendJson);
        return true;
    }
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

    if (request.method === "POST" && ["/api/bookings","/api/holds","/api/holds/release"].includes(url.pathname)) {
        if (url.pathname !== "/api/holds/release" && !allowBooking(request, response)) {
            sendJson(response, 429, { error: "Too many requests. Please try again later." });
            return true;
        }
        if (request.headers["content-type"]?.split(";")[0].trim() !== "application/json") {
            sendJson(response, 415, { error: "Expected JSON." });
            return true;
        }
        let payload;
        try {
            payload = await parseJsonBody(request);
        } catch (error) {
            sendJson(response, error instanceof RangeError ? 413 : 400, { error: "Invalid or oversized JSON." });
            return true;
        }
        if (url.pathname === "/api/holds/release") {
            if (typeof payload?.token === "string") release(payload.token);
            sendJson(response,200,{ok:true});
            return true;
        }
        if (url.pathname === "/api/holds") {
            const range = dateRange(payload);
            const held = range && hold(range);
            sendJson(response,held ? 201 : range ? 409 : 400,held || {error:"Check dates and availability."});
            return true;
        }
        const holdToken = payload?.holdToken;
        if (holdToken !== undefined && (typeof holdToken !== "string" || !holdToken)) {
            sendJson(response,400,{error:"Invalid hold."});
            return true;
        }
        if (holdToken) delete payload.holdToken;
        const { isValid, message, booking } = await validateBooking(payload);

        if (!isValid) {
            sendJson(response, 400, { error: message });
            return true;
        }

        const result = submit(booking,holdToken);
        if (!result) {
            sendJson(response, 409, { error: "Hold expired or dates unavailable. Check availability again." });
        } else {
            sendJson(response, 201, { booking: result });
        }
        return true;
    }

    return false;
}

listen(async (request, response) => {
    if (request.socket.encrypted) response.setHeader("Strict-Transport-Security", "max-age=31536000");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
        if (!allowRequest(request, response)) {
            sendJson(response, 429, { error: "Please try again later." });
            return;
        }
        let url;
        try {
            url = new URL(request.url, "http://localhost");
            decodeURIComponent(url.pathname);
        } catch {
            sendText(response, 400, "Invalid URL.");
            return;
        }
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
        console.error("Request failed", error.code || error.name);
        sendJson(response, 500, { error: "Something went wrong on the server." });
    }
});
