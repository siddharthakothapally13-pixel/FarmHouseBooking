const fs = require("node:fs");
const https = require("node:https");
const http = require("node:http");

function listen(handler) {
    const { TLS_CERT, TLS_KEY, NODE_ENV, PORT } = process.env;
    const tls = Boolean(TLS_CERT && TLS_KEY);
    if (!tls && (TLS_CERT || TLS_KEY || NODE_ENV === "production")) {
        throw Error("Set TLS_CERT and TLS_KEY to certificate and private key paths.");
    }
    const options = { requestTimeout: 20000, headersTimeout: 10000 };
    const server = tls ? https.createServer({
        ...options, minVersion: "TLSv1.2",
        cert: fs.readFileSync(TLS_CERT), key: fs.readFileSync(TLS_KEY)
    }, handler) : http.createServer(options, handler);
    const host = NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1";
    server.listen(Number(PORT ?? (tls ? 8443 : 3000)), host, () => {
        console.log(`Meadow Haven listening at ${tls ? "https" : "http"}://${host}:${server.address().port}`);
    });
}

// Direct connections only. Client-supplied forwarding headers are ignored.
function limiter(max, windowMs) {
    const clients = new Map();
    const sweep = setInterval(() => {
        const now = Date.now();
        for (const [ip, entry] of clients) if (entry.until <= now) clients.delete(ip);
    }, windowMs);
    sweep.unref();
    return (request, response) => {
        const ip = request.socket.remoteAddress;
        const now = Date.now();
        let entry = clients.get(ip);
        if (!entry || entry.until <= now) {
            if (!entry && clients.size >= 20000) {
                response.setHeader("Retry-After", "60");
                return false;
            }
            entry = { count: 0, until: now + windowMs };
            clients.set(ip, entry);
        }
        if (++entry.count <= max) return true;
        response.setHeader("Retry-After", String(Math.ceil((entry.until - now) / 1000)));
        return false;
    };
}

module.exports = { listen, limiter };
