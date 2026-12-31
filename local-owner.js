const { randomBytes, timingSafeEqual, createHash } = require("node:crypto");
const { change, list, activeHolds } = require("./store");
const { limiter } = require("./transport");
const allow = limiter(6, 600000);
const sessions = new Map();
const digest = value => createHash("sha256").update(value).digest();

module.exports = async function owner(req, res, route, parse, send) {
    const reply = (code, error) => send(res, code, { error });
    const secure = req.socket.encrypted ? "; Secure" : "";
    const cookie = (value, age) => res.setHeader("Set-Cookie",
        "mh_local=" + value + "; Path=/api/owner/; HttpOnly; SameSite=Strict; Max-Age=" + age + secure);
    const token = /(?:^|;\s*)mh_local=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || "")?.[1];
    if (req.method === "POST" && req.headers["content-type"]?.split(";")[0] !== "application/json") {
        return reply(415, "Expected JSON.");
    }
    for (const [id, expiry] of sessions) if (expiry <= Date.now()) sessions.delete(id);
    if (route === "logout" && req.method === "POST") {
        sessions.delete(token);
        cookie("", 0);
        return send(res, 200, {});
    }
    const { OWNER_EMAIL, OWNER_PASSWORD } = process.env;
    if (!OWNER_EMAIL || !OWNER_PASSWORD || OWNER_PASSWORD.length < 16) {
        return reply(403, "Set OWNER_EMAIL and a 16+ character OWNER_PASSWORD before starting the local server.");
    }
    if (route === "login" && req.method === "POST") {
        if (!allow(req, res)) return reply(429, "Try again in ten minutes.");
        const body = await parse(req).catch(() => null);
        if (typeof body?.password !== "string" ||
            !timingSafeEqual(digest(body.password), digest(OWNER_PASSWORD)) || body.email !== OWNER_EMAIL) {
            return reply(401, "Invalid owner credentials.");
        }
        sessions.delete(token);
        const value = randomBytes(32).toString("hex");
        sessions.set(value, Date.now() + 3600000);
        cookie(value, 3600);
        return send(res, 200, {});
    }
    if (!sessions.has(token)) return reply(401, "Please sign in.");
    if (route === "list" && req.method === "GET") return send(res, 200, { bookings: list(), holds:activeHolds(), serverTime:new Date().toISOString() });
    if (route === "change" && req.method === "POST") {
        const body = await parse(req).catch(() => null);
        if (typeof body?.id !== "string" || !["cancel","decline","confirm"].includes(body.action)) {
            return reply(400, "Invalid decision.");
        }
        try { return send(res, 200, { status: change(body.id, body.action) }); }
        catch { return reply(409, "Dates or status conflict. Refresh and review the request."); }
    }
    return reply(404, "Unknown action.");
};
