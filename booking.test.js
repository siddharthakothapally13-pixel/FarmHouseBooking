const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn, spawnSync } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { randomBytes } = require("node:crypto");

function setup(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meadow-"));
    const env = { ...process.env, NODE_ENV: "test", PORT: "0", BOOKING_DIR: dir, BOOKING_KEY: randomBytes(32).toString("hex") };
    delete env.TLS_KEY;
    delete env.TLS_CERT;
    let server;
    let base;
    async function stop() {
        if (server && server.exitCode === null && !server.killed) {
            const done = once(server, "exit");
            server.kill();
            await done;
        }
    }
    t.after(async () => {
        await stop();
        fs.rmSync(dir, { recursive: true, force: true });
    });
    async function start() {
        await stop();
        server = spawn(process.execPath, ["server.js"], { env, stdio: ["ignore", "pipe", "inherit"] });
        const [message] = await Promise.race([
            once(server.stdout, "data"),
            once(server, "exit").then(() => { throw Error("Startup failed"); })
        ]);
        base = message.toString().trim().split(" ").pop();
    }
    const run = (...args) => spawnSync(process.execPath, ["store.js", ...args], { env, encoding: "utf8" });
    const get = route => fetch(base + route);
    const post = (data = {}, headers = {}) => fetch(base + "/api/bookings", {
        method: "POST", headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({
            guestName: "Sample Visitor", guestEmail: "visitor@example.org", guests: "2",
            stayType: "Palm Grove Cottage", checkIn: "2099-05-10", checkOut: "2099-05-12", ...data
        })
    });
    return { start, stop, run, get, post, dir, env };
}

test("private storage, owner decisions, overlaps and adjacent dates", async t => {
    const { start, stop, run, post, get, dir, env } = setup(t);
    await start();
    const results = await Promise.all([post(), post()]);
    assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
    const ids = [(await results.find(r=>r.status===201).json()).booking.id];
    assert.equal(run("confirm", ids[0]).status, 0);
    assert.equal(run("confirm", ids[0]).status, 1);
    await start();
    assert.equal((await post()).status, 409);
    assert.equal((await post({checkIn:"2099-05-12", checkOut:"2099-05-14"})).status, 201);
    assert.equal(run("cancel", ids[0]).status, 0);
    assert.equal((await post()).status, 201);
    for (const route of ["/api/bookings", "/private/requests.sqlite", "/data/bookings.json", "/store.js", "/.git/config"]) {
        assert.equal((await get(route)).status, 404);
    }
    await stop();
    assert.equal(JSON.parse(run("show", ids[0]).stdout).guestEmail, "visitor@example.org");
    const bytes = fs.readFileSync(path.join(dir, "requests.sqlite"));
    assert.equal(bytes.includes("visitor@example.org"), false);
    assert.equal(bytes.includes("Sample Visitor"), false);
    env.BOOKING_KEY = randomBytes(32).toString("hex");
    assert.notEqual(run("list").status, 0);
});

test("date, capacity, body and content type validation", async t => {
    const { start, post } = setup(t);
    await start();
    for (const data of [{ guests: "3" }, { checkIn: "2099-02-30" }, { checkOut: "2099-05-10" },
        { checkIn: "2001-01-01" }, { guestEmail: "invalid" }, { stayType: "Sunrise Field House", checkOut: "2099-05-11" }]) {
        assert.equal((await post(data)).status, 400);
    }
    assert.equal((await post({ requests: "a".repeat(20000) })).status, 413);
    assert.equal((await post({}, {"Content-Type":"text/plain"})).status, 415);
});

test("booking limits use the connection address", async t => {
    const { start, post } = setup(t);
    await start();
    for (let i = 0; i < 10; i++) assert.equal((await post({ guests: "0" })).status, 400);
    const limited = await post({}, {"X-Forwarded-For": "192.0.2.1"});
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get("Retry-After")) > 0);
});

test("production requires TLS and a key", t => {
    const { env } = setup(t);
    env.NODE_ENV = "production";
    const run = () => spawnSync(process.execPath, ["server.js"], { env, timeout: 3000, encoding: "utf8" });
    assert.match(run().stderr, /TLS_CERT/);
    delete env.BOOKING_KEY;
    assert.match(run().stderr, /BOOKING_KEY/);
});

test("owner access, availability and session revocation", async t => {
    const { env, start, post, get } = setup(t);
    env.OWNER_EMAIL = "owner@example.org";
    env.OWNER_PASSWORD = randomBytes(24).toString("hex");
    await start();
    const { booking } = await (await post()).json();
    const url = (await get("/api/health")).url.replace("health","owner/");
    const dates = "/api/availability?stayType=Palm%20Grove%20Cottage&checkIn=2099-05-10&checkOut=2099-05-12";
    assert.equal((await (await get(dates)).json()).available, false);
    let cookie = "";
    const call = (route, data) => fetch(url + route, {
        method: data ? "POST" : "GET", headers: { cookie, "Content-Type":"application/json" }, body: JSON.stringify(data)
    });
    assert.equal((await call("list")).status, 401);
    assert.equal((await call("login", {email:env.OWNER_EMAIL, password:"wrong"})).status, 401);
    const login = await call("login", {email:env.OWNER_EMAIL, password:env.OWNER_PASSWORD});
    assert.equal(login.status, 200);
    cookie = login.headers.get("set-cookie").split(";")[0];
    assert.equal((await (await call("list")).json()).bookings[0].id, booking.id);
    assert.equal((await call("change", {id:booking.id, action:"confirm"})).status, 200);
    assert.equal((await (await get(dates)).json()).available, false);
    assert.equal((await call("logout", {})).status, 200);
    assert.equal((await call("list")).status, 401);
});

test("exclusive holds, release, token binding and conversion to a time-limited request", async t => {
    const {start,get,post,run} = setup(t);
    await start();
    const url = (await get("/api/health")).url.replace("health","holds");
    const dates = {stayType:"Palm Grove Cottage",checkIn:"2099-05-10",checkOut:"2099-05-12"};
    const send = (path="",data=dates) => fetch(url+path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
    const results = await Promise.all([send(),send(),send()]);
    assert.deepEqual(results.map(r=>r.status).sort(),[201,409,409]);
    const held = await results.find(r=>r.status===201).json();
    assert.equal(Date.parse(held.expiresAt)-Date.parse(held.serverTime),600000);
    assert.equal((await post()).status,409);
    assert.equal((await post({holdToken:held.token,checkOut:"2099-05-14"})).status,409);
    assert.equal((await send("/release",{token:held.token})).status,200);
    assert.equal((await post({holdToken:held.token})).status,409);
    const {token} = await (await send()).json();
    const {booking} = await (await post({holdToken:token})).json();
    assert.ok(Math.abs(Date.parse(booking.expiresAt)-Date.now()-86400000)<10000);
    assert.equal((await post({holdToken:token})).status,409);
    assert.equal(run("decline",booking.id).status,0);
    assert.equal((await send()).status,201);
});

test("expired holds and pending requests immediately release inventory", async t => {
    const {DatabaseSync} = require("node:sqlite");
    const {start,get,post,dir,run} = setup(t);
    await start();
    const db = new DatabaseSync(path.join(dir,"requests.sqlite"));
    t.after(()=>db.close());
    const url = (await get("/api/health")).url.replace("health","holds");
    const res = await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({stayType:"Palm Grove Cottage",checkIn:"2099-05-10",checkOut:"2099-05-12"})});
    const {token} = await res.json();
    db.exec("update holds set expires_at='2000-01-01T00:00:00.000Z'");
    assert.equal((await post({holdToken:token})).status,409);
    const {booking} = await (await post()).json();
    db.exec("update bookings set created='2000-01-01T00:00:00.000Z'");
    assert.equal(run("confirm",booking.id).status,1);
    assert.equal((await post()).status,201);
});
