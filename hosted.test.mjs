import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import api from "./supabase/functions/meadow/handler.mjs";

test("Supabase Edge handler with a simulated Supabase transport", async t => {
    const env = {SERVICE:"test-service"};
    env.BOOKING_KEY = randomBytes(32).toString("hex");
    env.SUPABASE_URL = "https://test.invalid";
    env.SUPABASE_PUBLISHABLE_KEY = "test";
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
        method: body ? "POST" : "GET", headers:{"Content-Type":"application/json","x-meadow-session":cookie.split("=")[1] || ""},body:JSON.stringify(body)
    }),{ip:"192.0.2.1",...env});
    assert.equal((await call("owner/list")).status,401);
    assert.equal((await call("owner/list",undefined,"mh_owner=other")).status,401);
    const guest = {guestName:"Demo",guestEmail:"visitor@example.org",checkIn:"2099-01-01",checkOut:"2099-01-03",guests:"2",stayType:"Palm Grove Cottage"};
    assert.equal((await call("bookings",{...guest,guests:"5"})).status,400);
    const response = await call("bookings",guest);
    assert.equal(response.status,201);
    assert.ok(!JSON.stringify(saved).includes(guest.guestEmail));
    const login = await call("owner/login",{email:"host@example.org",password:"test"});
    assert.match(login.headers.get("x-meadow-cookie"),/Secure; HttpOnly; SameSite=Strict/);
    const rows = await (await call("owner/list",undefined,"mh_owner=session")).json();
    assert.equal(rows.bookings[0].guestEmail,guest.guestEmail);
    assert.equal((await call("owner/change",{action:"confirm",id:saved.id},"mh_owner=session")).status,200);
    assert.equal((await call("owner/logout",{},"mh_owner=session")).status,200);
});

test("Netlify proxy keeps the session out of browser JavaScript", async t => {
    const {default:proxy} = await import("./netlify/functions/api.mjs");
    process.env.SUPABASE_URL = "https://test.invalid";
    process.env.SUPABASE_PUBLISHABLE_KEY = "test";
    t.mock.method(globalThis, "fetch", async (url, opts) => {
        assert.equal(url, "https://test.invalid/functions/v1/meadow/api/owner/login");
        assert.equal(opts.headers["x-meadow-ip"], "192.0.2.1");
        return Response.json({}, {headers:{"x-meadow-cookie":"mh_owner=test; Secure; HttpOnly; SameSite=Strict"}});
    });
    const response = await proxy(new Request("https://app.invalid/api/owner/login",{
        method:"POST",headers:{"Content-Type":"application/json"},body:"{}"
    }),{ip:"192.0.2.1"});
    assert.match(response.headers.get("Set-Cookie"), /HttpOnly/);
    assert.equal(response.headers.has("x-meadow-cookie"),false);
    assert.deepEqual(await response.json(),{});
});

test("password reset requires a Supabase session and forwards only the new password", async t => {
    const {default:proxy} = await import("./netlify/functions/api.mjs");
    process.env.SUPABASE_URL = "https://test.invalid";
    process.env.SUPABASE_PUBLISHABLE_KEY = "test";
    const password = randomBytes(20).toString("hex");
    const request = data => proxy(new Request("https://app.invalid/api/owner/password", {
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)
    }),{});
    const mock = t.mock.method(globalThis, "fetch", async (url,opts) => {
        assert.equal(url,"https://test.invalid/auth/v1/user");
        assert.equal(opts.method,"PUT");
        assert.deepEqual(JSON.parse(opts.body),{password});
        if (opts.headers.Authorization !== "Bearer test.valid.session") return Response.json({},{status:401});
        return Response.json({email:"owner@example.org"});
    });
    assert.equal((await request({password})).status,401);
    assert.equal((await request({token:"test.valid.session",password:"a"})).status,400);
    assert.equal(mock.mock.callCount(),0);
    assert.equal((await request({token:"test.expired.session",password})).status,401);
    const response = await request({token:"test.valid.session",password,email:"other@example.org"});
    assert.deepEqual(await response.json(),{ok:true});
    assert.match(response.headers.get("cache-control"),/no-store/);
});
