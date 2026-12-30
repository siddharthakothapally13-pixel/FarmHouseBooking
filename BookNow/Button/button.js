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
                : "Already reserved. Choose another stay or different dates.";
            submitButton.disabled = saving || !data.available;
        } catch {
            if (version === checkVersion) {
                summary.textContent = "Live check unavailable. We’ll verify the dates when you submit.";
                submitButton.disabled = saving;
            }
        }
    }

    function updateOptions() {
        const version = ++checkVersion;
        clearTimeout(timer);
        submitButton.disabled = saving || !stays.length;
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
            updateOptions();
            submitButton.disabled = false;
        } catch {
            bookingStatus.textContent = "Unable to load stays. Please reload the page.";
        }
    }

    stay.addEventListener("change", updateOptions);
    arrival.addEventListener("change", updateOptions);
    departure.addEventListener("change", updateOptions);
    loadOptions();
    bookingForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        if (saving || submitButton.disabled) return;
        saving = true;
        const formData = new FormData(bookingForm);
        const payload = {
            guestName: formData.get("guest-name"),
            guestEmail: formData.get("guest-email"),
            checkIn: formData.get("check-in"),
            checkOut: formData.get("check-out"),
            guests: formData.get("guests"),
            stayType: formData.get("stay-type"),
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
                throw new Error(result.error || "Unable to save this booking request.");
            }

            bookingStatus.textContent = `Request received and awaiting confirmation. Save your reference: ${result.booking.id}`;
            bookingForm.reset();
            updateOptions();

        } catch (error) {
            bookingStatus.classList.add("is-error");
            bookingStatus.textContent = error.message;
        } finally {
            saving = false;
            updateOptions();
        }
    });
}
