import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import api from "./netlify/functions/api.mjs";

test("Netlify handler with a simulated Supabase transport", async t => {
    process.env.BOOKING_KEY = randomBytes(32).toString("hex");
    process.env.SUPABASE_URL = "https://test.invalid";
    process.env.SUPABASE_PUBLISHABLE_KEY = "test";
    let saved;
    t.mock.method(globalThis, "fetch", async (url, opts) => {
        const { operation, payload } = JSON.parse(opts.body);
        if (url.includes("/token?")) return Response.json({access_token:"session"});
        if (operation === "limit") return Response.json({allowed:true});
        if (operation === "availability") return Response.json({available:true});
        if (operation === "submit") {
            saved = payload;
            return Response.json({booking:{id:saved.id,status:"pending"}});
        }
        if (opts.headers.Authorization !== "Bearer session") return Response.json({error:"forbidden"});
        if (operation === "owner") return Response.json({ok:true});
        if (operation === "list") return Response.json({bookings:[saved]});
        return Response.json({status:"confirmed"});
    });
    const call = (path,body,cookie="") => api(new Request("https://app.invalid/api/" + path,{
        method: body ? "POST" : "GET", headers:{"Content-Type":"application/json",cookie},body:JSON.stringify(body)
    }),{ip:"192.0.2.1"});
    assert.equal((await call("owner/list")).status,401);
    assert.equal((await call("owner/list",undefined,"mh_owner=other")).status,401);
    const guest = {guestName:"Demo",guestEmail:"visitor@example.org",checkIn:"2099-01-01",checkOut:"2099-01-03",guests:"2",stayType:"Palm Grove Cottage"};
    assert.equal((await call("bookings",{...guest,guests:"5"})).status,400);
    const response = await call("bookings",guest);
    assert.equal(response.status,201);
    assert.ok(!JSON.stringify(saved).includes(guest.guestEmail));
    const login = await call("owner/login",{email:"host@example.org",password:"test"});
    assert.match(login.headers.get("Set-Cookie"),/Secure; HttpOnly; SameSite=Strict/);
    const rows = await (await call("owner/list",undefined,"mh_owner=session")).json();
    assert.equal(rows.bookings[0].guestEmail,guest.guestEmail);
    assert.equal((await call("owner/change",{action:"confirm",id:saved.id},"mh_owner=session")).status,200);
    assert.equal((await call("owner/logout",{},"mh_owner=session")).status,200);
});
