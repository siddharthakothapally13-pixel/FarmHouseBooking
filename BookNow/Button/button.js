const bookingForm = document.getElementById("booking-form");
const bookingStatus = document.getElementById("booking-status");
const submitButton = bookingForm ? bookingForm.querySelector('button[type="submit"]') : null;

if (bookingForm && bookingStatus && submitButton) {
    const arrival = document.getElementById("check-in");
    const departure = document.getElementById("check-out");
    const stay = document.getElementById("stay-type");
    const guests = document.getElementById("guests");
    const summary = document.getElementById("stay-summary");
    let stays = [];
    let checkVersion = 0;
    let timer;
    let saving = false;
    let active = null;
    let busy = false;
    const holdButton = document.getElementById("hold");
    const title = document.getElementById("hold-title");
    const copy = document.getElementById("hold-copy");
    const key = "meadow.hold.v2";
    const dates = () => ({stayType:stay.value,checkIn:arrival.value,checkOut:departure.value});
    const fmt = value => new Date(value).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"});
    const slots = [stay,arrival,departure];
    function lock(value) {
        slots.forEach(input => input.disabled = value);
    }
    function persist() {
        try {
            if (active) sessionStorage.setItem(key,JSON.stringify(active));
            else sessionStorage.removeItem(key);
        } catch { /* Timers still work with storage disabled. */ }
    }
    function clearHold(message) {
        active = null;
        persist();
        lock(false);
        title.textContent = message;
        copy.textContent = "After you send a request, the host has 24 hours to confirm.";
        holdButton.textContent = "Hold these dates";
        updateOptions();
    }
    function tick() {
        if (!active || busy || saving) return;
        const seconds = Math.ceil((active.until - Date.now()) / 1000);
        if (seconds <= 0) return clearHold("Hold expired. Check your dates again.");
        title.textContent = "Dates held · " + Math.floor(seconds/60) + ":" + String(seconds%60).padStart(2,"0") + " left";
    }
    setInterval(tick, 1000);
    function showHold() {
        const property = stays.find(item => item.title === active.stayType);
        if (property) {
            const nights = (Date.parse(active.checkOut) - Date.parse(active.checkIn)) / 86400000;
            const total = nights * Number(property.price.match(/[0-9]+/)[0]);
            summary.textContent = "Held for you · " + nights + (nights === 1 ? " night" : " nights") + " · $" + total.toLocaleString("en-US") + " estimated";
        }
        ++checkVersion;
        clearTimeout(timer);
        lock(true);
        holdButton.disabled = false;
        holdButton.textContent = "Release dates";
        submitButton.disabled = false;
        copy.textContent = "Submit by " + fmt(active.expiresAt) + ". The host then has 24 hours to confirm.";
        tick();
    }
    holdButton.onclick = async () => {
        if (busy || saving) return;
        busy = true;
        lock(true);
        holdButton.disabled = submitButton.disabled = true;
        const releasing = !!active;
        title.textContent = releasing ? "Releasing dates…" : "Securing your dates…";
        const started = Date.now();
        try {
            const res = await fetch(releasing ? "/api/holds/release" : "/api/holds", {
                method:"POST",headers:{"Content-Type":"application/json"},
                body:JSON.stringify(releasing ? {token:active.token} : dates())
            });
            const data = await res.json();
            if (!res.ok) throw Error(data.error || "Please try again.");
            if (releasing) clearHold("Dates released.");
            else {
                active = {...dates(),...data,until:started+Date.parse(data.expiresAt)-Date.parse(data.serverTime)};
                persist();
                showHold();
            }
        } catch (e) {
            if (active) { showHold(); copy.textContent = "Release failed. Retry or let the timer expire."; }
            else clearHold(e.message);
        } finally { busy = false; tick(); }
    };

    async function availability(property, nights, version) {
        const query = new URLSearchParams({ stayType:property.title, checkIn:arrival.value, checkOut:departure.value });
        const total = nights * Number(property.price.match(/[0-9]+/)[0]);
        try {
            const response = await fetch("/api/availability?" + query, { cache:"no-store" });
            const data = await response.json();
            if (version !== checkVersion) return;
            if (!response.ok) throw Error();
            summary.textContent = data.available
                ? "Available to request · " + nights + (nights === 1 ? " night" : " nights") + " · $" + total.toLocaleString("en-US") + " estimated"
                : "Held or booked. Try another date or check again shortly.";
            holdButton.disabled = !data.available;
            if (!data.available) timer = setTimeout(() => {
                if (!active && !busy && version === checkVersion && !document.hidden) updateOptions();
            },30000);
        } catch {
            if (version === checkVersion) {
                summary.textContent = "Live check unavailable. Try holding the dates to check again.";
                holdButton.disabled = false;
            }
        }
    }

    function updateOptions() {
        const version = ++checkVersion;
        clearTimeout(timer);
        submitButton.disabled = holdButton.disabled = true;
        const property = stays.find(item => item.title === stay.value);
        const minimum = property?.minimumNights || 1;
        arrival.min = new Date().toISOString().slice(0, 10);
        const start = Date.parse(arrival.value || arrival.min);
        departure.min = new Date(start + minimum * 86400000).toISOString().slice(0, 10);
        for (const option of guests.options) {
            if (option.value) option.disabled = Number(option.value) > parseInt(property?.guests || "5", 10);
        }
        if (guests.selectedOptions[0]?.disabled) guests.value = "";
        summary.textContent = property
            ? property.guests + " maximum · " + minimum + " night minimum · " + property.price
            : "";
        const nights = (Date.parse(departure.value) - start) / 86400000;
        if (property && arrival.value >= arrival.min && nights >= minimum) {
            summary.textContent = "Checking your dates…";
            submitButton.disabled = true;
            timer = setTimeout(() => availability(property, nights, version), 180);
        }
    }

    async function loadOptions() {
        try {
            const response = await fetch("/api/stays");
            if (!response.ok) throw Error();
            stays = (await response.json()).stays;
            const selected = new URLSearchParams(location.search).get("stay");
            for (const item of stays) {
                stay.add(new Option(item.title, item.title, false, selected === item.id));
            }
            let previous;
            try { previous = JSON.parse(sessionStorage.getItem(key)); } catch {}
            if (previous?.until > Date.now() && stays.some(item => item.title === previous.stayType)) {
                active = previous;
                stay.value = active.stayType;
                arrival.value = active.checkIn;
                departure.value = active.checkOut;
            }
            updateOptions();
            if (active) showHold();
        } catch {
            bookingStatus.textContent = "Unable to load stays. Please reload the page.";
        }
    }

    stay.addEventListener("change", updateOptions);
    arrival.addEventListener("change", updateOptions);
    departure.addEventListener("change", updateOptions);
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden && !busy && !saving && !active && stays.length) updateOptions();
    });
    loadOptions();
    bookingForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        tick();
        if (!active || busy || saving || submitButton.disabled) return;
        holdButton.disabled = true;
        saving = true;
        const formData = new FormData(bookingForm);
        const payload = {
            guestName: formData.get("guest-name"),
            guestEmail: formData.get("guest-email"),
            checkIn: active.checkIn,
            checkOut: active.checkOut,
            guests: formData.get("guests"),
            stayType: active.stayType,
            holdToken: active.token,
            requests: formData.get("requests")
        };

        submitButton.disabled = true;
        bookingStatus.classList.remove("is-error");
        bookingStatus.textContent = "Saving your booking request...";

        try {
            const response = await fetch("/api/bookings", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(payload)
            });

            const result = await response.json();

            if (!response.ok) {
                if (response.status === 409) clearHold("Check your dates again.");
                throw new Error(result.error || "Unable to save this booking request.");
            }

            bookingStatus.textContent = `Request received. Host decision due by ${fmt(result.booking.expiresAt)}. Save your reference: ${result.booking.id}`;
            bookingForm.reset();
            clearHold("Hold dates for another stay");

        } catch (error) {
            bookingStatus.classList.add("is-error");
            bookingStatus.textContent = error.message;
        } finally {
            saving = false;
            if (active) showHold();
        }
    });
}
