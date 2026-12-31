import { createHmac, createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { Buffer } from "node:buffer";
import { validateBooking, dateRange } from "../../../rules.mjs";
const validToken = value => typeof value === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
function reply(status, data, cookie) {
    const headers = { "Cache-Control":"private, no-store", "X-Content-Type-Options":"nosniff" };
    if (cookie !== undefined) headers["x-meadow-cookie"] =
        "mh_owner=" + cookie + "; Path=/api/owner/; Max-Age=" + (cookie ? 3600 : 0) + "; Secure; HttpOnly; SameSite=Strict";
    return Response.json(data, { status, headers });
}
function seal(key, id, data) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(id));
    const body = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final()]);
    return Buffer.concat([iv,cipher.getAuthTag(),body]).toString("base64");
}
function open(key, {details, ...row}) {
    const bytes = Buffer.from(details,"base64");
    const cipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0,12));
    cipher.setAAD(Buffer.from(row.id));
    cipher.setAuthTag(bytes.subarray(12,28));
    return { ...row, ...JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]).toString()) };
}
async function handle(req, context) {
    const url = new URL(req.url);
    const route = url.pathname.split("/api/").pop();
    const get = req.method === "GET";
    const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, BOOKING_KEY, SERVICE } = context;
    if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY || !/^[a-f0-9]{64}$/i.test(BOOKING_KEY || "")) {
        return reply(503,{ error:"The booking service is awaiting configuration." });
    }
    const derive = purpose => createHmac("sha256", Buffer.from(BOOKING_KEY,"hex")).update(purpose).digest();
    const token = /(?:^|;\s*)mh_owner=([A-Za-z0-9_.-]+)(?:;|$)/.exec("mh_owner=" + (req.headers.get("x-meadow-session") || ""))?.[1];
    async function upstream(path, data, jwt) {
        const headers = { apikey:jwt === SERVICE ? SERVICE : SUPABASE_PUBLISHABLE_KEY, "Content-Type":"application/json" };
        if (jwt) headers.Authorization = "Bearer " + jwt;
        return fetch(SUPABASE_URL + path, { method:"POST", headers, body:JSON.stringify(data), signal:AbortSignal.timeout(8000) });
    }
    async function rpc(operation, payload = {}, jwt) {
        const res = await upstream("/rest/v1/rpc/meadow_api", {
            gateway_token:derive("gateway").toString("hex"), operation, payload
        }, jwt || SERVICE);
        if (jwt && [401,403].includes(res.status)) return { error:"forbidden" };
        if (!res.ok) throw Error("Database unavailable");
        return res.json();
    }
    const denied = () => reply(401,{ error:"Sign in with a verified owner account." },"");
    const conflict = () => reply(409,{error:"Dates or booking status changed. Choose different dates or refresh."});
    if (get) {
        if (route === "availability") {
            const range = dateRange(Object.fromEntries(url.searchParams));
            if (!range) return reply(400,{error:"Check your dates."});
            return reply(200,await rpc("availability",{stay:range.stay.title,arrival:range.checkIn,departure:range.checkOut}));
        }
        if (route === "health") {
            await rpc("availability",{ stay:"health",arrival:"2000-01-01",departure:"2000-01-02" });
            return reply(200,{status:"ok"});
        }
        if (route === "owner/list") {
            if (!token) return denied();
            const bookings = [];
            let holds = [];
            for (let offset = 0; ; offset += 100) {
                const result = await rpc("list",{offset},token);
                if (result.error) return denied();
                if (!offset) holds = result.holds || [];
                bookings.push(...result.bookings.map(row => open(derive("guests"),row)));
                if (result.bookings.length < 100) break;
            }
            return reply(200,{bookings,holds,serverTime:new Date().toISOString()});
        }
        return reply(404,{error:"Unknown endpoint."});
    }
    if (req.method !== "POST" || req.headers.get("content-type")?.split(";")[0] !== "application/json") {
        return reply(415,{error:"Expected JSON POST."});
    }
    if (route === "owner/logout") {
        if (token) await upstream("/auth/v1/logout?scope=local",{},token);
        return reply(200,{},"");
    }
    if (["owner/login","bookings","holds"].includes(route)) {
        const client = derive("limit:" + route + ":" + context.ip).toString("hex");
        if (!(await rpc("limit",{client})).allowed) return reply(429,{error:"Too many attempts. Try again in ten minutes."});
    }
    const bytes = await req.arrayBuffer();
    if (bytes.byteLength > 16384) return reply(413,{error:"Request too large."});
    let body;
    try { body = JSON.parse(new TextDecoder().decode(bytes)); }
    catch { return reply(400,{error:"Invalid JSON."}); }
    if (route === "owner/login") {
        if (typeof body?.email !== "string" || typeof body.password !== "string") return denied();
        const res = await upstream("/auth/v1/token?grant_type=password",{email:body.email,password:body.password});
        if (!res.ok) return denied();
        const {access_token} = await res.json();
        if (!access_token || !(await rpc("owner",{},access_token)).ok) return denied();
        return reply(200,{},access_token);
    }
    if (route === "owner/change") {
        if (!token) return denied();
        if (!["confirm","cancel","decline"].includes(body?.action) || typeof body.id !== "string") return reply(400,{error:"Invalid action."});
        const data = await rpc(body.action,{id:body.id},token);
        if (data.error === "forbidden") return denied();
        return data.error ? conflict() : reply(200,data);
    }
    if (route === "holds") {
        const range = dateRange(body);
        if (!range) return reply(400,{error:"Check the dates and minimum stay."});
        const held = await rpc("hold",{stay:range.stay.title,arrival:range.checkIn,departure:range.checkOut});
        return held.error ? conflict() : reply(201,held);
    }
    if (route === "holds/release") {
        if (!validToken(body?.token)) return reply(400,{error:"Invalid hold."});
        return reply(200,await rpc("release",{token:body.token}));
    }
    if (route !== "bookings") return reply(404,{error:"Unknown endpoint."});
    const holdToken = body?.holdToken;
    if (holdToken !== undefined && !validToken(holdToken)) return reply(400,{error:"Invalid hold."});
    if (holdToken) delete body.holdToken;
    const result = validateBooking(body);
    if (!result.isValid) return reply(400,{error:result.message});
    const {stayType:stay, checkIn:arrival, checkOut:departure, ...info} = result.booking;
    const id = "MH-" + randomUUID();
    const data = await rpc("submit",{token:holdToken,id,stay,arrival,departure,details:seal(derive("guests"),id,info)});
    if (data.error === "expired") return reply(409,{error:"Your hold expired. Please check availability again."});
    return data.error ? conflict() : reply(201,data);
}

export default async function api(req, context) {
    try { return await handle(req, context); }
    catch { return reply(503,{error:"Booking service temporarily unavailable. Please retry."}); }
}
