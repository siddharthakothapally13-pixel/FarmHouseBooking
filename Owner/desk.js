const el = id => document.getElementById(id);
let bookings = [];
let holds = [];
let offset = 0;
let generation = 0;

function notice(text, error = false) {
    el("notice").textContent = text;
    el("notice").classList.toggle("error", error);
}

function session(active) {
    generation++;
    el("gate").hidden = active;
    el("desk").hidden = el("logout").hidden = !active;
    el("password").value = "";
    if (!active) {
        bookings = [];
        holds = [];
        el("holds").replaceChildren();
        el("search").value = el("filter").value = "";
        el("records").replaceChildren();
        el("counts").replaceChildren();
    }
}

async function api(path, body) {
    const res = await fetch("/api/owner/" + path, body ? {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
    } : { cache: "no-store" });
    const data = await res.json();
    if (path === "login" && res.status === 401) {
        throw Error("Sign-in failed. Check your owner email and Meadow Haven password.");
    }
    if (res.status === 401 || res.status === 403) session(false);
    if (!res.ok) throw Error(data.error || "Request failed. Try again.");
    return data;
}

function add(parent, tag, text, css = "") {
    const node = document.createElement(tag);
    node.textContent = text;
    node.className = css;
    parent.append(node);
    return node;
}

function clocks() {
    const now = Date.now() + offset;
    for (const node of document.querySelectorAll("[data-deadline]")) {
        const end = Number(node.dataset.deadline);
        const seconds = Math.max(0,Math.ceil((end-now)/1000));
        node.textContent = new Date(end).toLocaleString() + " · " +
            (seconds ? Math.floor(seconds/3600) + "h " + Math.floor(seconds/60)%60 + "m " + seconds%60 + "s left" : "Expired");
    }
}
setInterval(() => {
    if (el("desk").hidden) return;
    const expired = item => item.expires_at && Date.parse(item.expires_at) <= Date.now()+offset;
    if (holds.some(expired) || bookings.some(b=>b.status==="pending" && expired(b))) {
        holds = holds.filter(h=>!expired(h));
        for (const b of bookings) if (b.status==="pending" && expired(b)) b.status="expired";
        render();
    } else clocks();
},1000);
function render() {
    el("holds").replaceChildren();
    for (const hold of holds) {
        const row = add(el("holds"),"article","");
        add(row,"strong","Guest filling out form · " + hold.stay);
        add(row,"p",hold.arrival + " → " + hold.departure);
        add(row,"small","").dataset.deadline = Date.parse(hold.expires_at);
    }
    el("counts").replaceChildren();
    for (const status of ["pending", "confirmed", "declined", "cancelled"]) {
        const tile = add(el("counts"), "div", "");
        add(tile, "strong", bookings.filter(b => b.status === status).length);
        add(tile, "span", status[0].toUpperCase() + status.slice(1));
    }
    const list = el("records");
    list.replaceChildren();
    const term = el("search").value.trim().toLowerCase();
    for (const b of bookings) {
        if (el("filter").value && b.status !== el("filter").value) continue;
        if (![b.id,b.guestName,b.guestEmail,b.stay].join(" ").toLowerCase().includes(term)) continue;
        const card = add(list, "article", "");
        const top = add(card, "div", "", "row");
        add(top, "h2", b.stay);
        add(top, "b", b.status, b.status);
        add(card, "strong", b.arrival + " → " + b.departure + " · " + b.guests + (b.guests === "1" ? " guest" : " guests"));
        add(card, "p", b.guestName + " · " + b.guestEmail + (b.requests ? "\n" + b.requests : ""));
        add(card, "small", b.id);
        if (b.status === "pending" && b.expires_at) {
            add(card,"small","").dataset.deadline = Date.parse(b.expires_at);
        }
        const actions = add(card, "div", "", "row");
        const choices = b.status === "pending" ? ["Confirm","Decline"] : b.status === "confirmed" ? ["Cancel"] : [];
        for (const label of choices) {
            const button = add(actions, "button", label, label === "Confirm" ? "button" : "");
            button.onclick = async () => {
                if (!confirm(label + " this stay for " + b.guestName + " on " + b.arrival + "?")) return;
                button.disabled = true;
                try {
                    await api("change", { id:b.id, action:label.toLowerCase() });
                    await refresh();
                    notice("Updated. Contact the guest directly to share the decision.");
                } catch (error) { notice(error.message, true); }
                finally { button.disabled = false; }
            };
        }
    }
    clocks();
    if (!list.childElementCount) add(list, "p", bookings.length ? "No matching reservations." : "New booking requests will appear here.");
}

async function refresh() {
    const current = ++generation;
    const data = await api("list");
    if (generation !== current) return;
    session(true);
    holds = data.holds || [];
    offset = data.serverTime ? Date.parse(data.serverTime)-Date.now() : 0;
    bookings = data.bookings;
    render();
    notice("");
}

el("signin").onsubmit = async event => {
    event.preventDefault();
    const button = event.target.querySelector("button");
    button.disabled = true;
    notice("Signing in…");
    try {
        await api("login", { email: el("email").value.trim(), password: el("password").value });
        await refresh();
    } catch (error) { notice(error.message, true); }
    finally { button.disabled = false; el("password").value = ""; }
};
el("logout").onclick = async () => {
    session(false);
    try { await api("logout", {}); notice("Signed out."); }
    catch { notice("Sign-out failed. Clear site cookies before leaving this device.", true); }
};
el("refresh").onclick = () => refresh().catch(e => notice(e.message,true));
el("filter").onchange = el("search").oninput = render;
function readRecovery() {
    const params = new URLSearchParams(location.hash.slice(1));
    if (!params.has("access_token") && !params.has("error")) return "";
    history.replaceState(null, "", location.pathname);
    if (params.get("type") === "recovery" && params.get("access_token")) return params.get("access_token");
    notice("This recovery link is invalid or expired. Request a new one.", true);
    return "";
}

let recovery = readRecovery();
if (recovery) {
    el("signin").hidden = true;
    el("reset").hidden = false;
    el("new-password").focus();
}
el("reset").onsubmit = async event => {
    event.preventDefault();
    const password = el("new-password").value;
    if (!recovery) return notice("Open a fresh password reset link.", true);
    if (password !== el("repeat-password").value) return notice("The passwords do not match.", true);
    const button = event.target.querySelector("button");
    button.disabled = true;
    notice("Saving…");
    try {
        await api("password", {token:recovery, password});
        recovery = "";
        el("reset").reset();
        el("reset").hidden = true;
        el("signin").hidden = false;
        notice("Password saved. Sign in with your new Meadow Haven password.");
        el("email").focus();
    } catch (error) { notice(error.message, true); }
    finally { button.disabled = false; }
};
window.addEventListener("pagehide", () => {
    recovery = "";
    el("reset").reset();
    el("reset").hidden = true;
    el("signin").hidden = false;
    session(false);
});
window.addEventListener("pageshow", () => {
    if (!recovery) refresh().catch(() => {});
});

// Refresh the calendar without resetting the owner's search or status filter.
setInterval(async () => {
    if (document.hidden || el("desk").hidden || document.querySelector("#records button:disabled")) return;
    const current = generation;
    try {
        const data = await api("list");
        if (generation !== current) return;
        if (JSON.stringify([holds,bookings]) !== JSON.stringify([data.holds,data.bookings])) {
            holds = data.holds || [];
            bookings = data.bookings;
            offset = Date.parse(data.serverTime)-Date.now();
            render();
        }
    } catch { notice("Calendar refresh failed. Sign in again if your session expired.",true); }
},30000);
