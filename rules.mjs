import stays from "./data/stays.json" with { type:"json" };
const todayISO = () => new Date().toISOString().slice(0, 10);

function validDate(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
        new Date(value).toISOString().slice(0, 10) === value;
}

function validateBooking(payload) {
    const fields = ["guestName", "guestEmail", "checkIn", "checkOut", "guests", "stayType", "requests"];
    if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
        Object.keys(payload).some(field => !fields.includes(field) || typeof payload[field] !== "string")) {
        return { message: "Invalid request fields." };
    }
    const booking = Object.fromEntries(fields.map(field => [field, (payload[field] || "").trim()]));
    const { guestName, guestEmail, checkIn, checkOut, guests, stayType, requests } = booking;
    if (!guestName || guestName.length > 100 || /[\x00-\x1f]/.test(guestName) ||
        guestEmail.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(guestEmail) ||
        requests.length > 2000) return { message: "Check your name, email and special requests." };

    const stay = stays.find(item => item.title === stayType);
    if (!stay || !/^[1-5]$/.test(guests) || Number(guests) > parseInt(stay.guests, 10)) {
        return { message: "Please choose a stay that fits your group." };
    }
    const today = todayISO();
    const nights = (Date.parse(checkOut) - Date.parse(checkIn)) / 86400000;
    if (!validDate(checkIn) || !validDate(checkOut) || checkIn < today || nights < stay.minimumNights) {
        return { message: "Check your dates. Minimum nights for this stay: " + stay.minimumNights };
    }
    return { isValid: true, booking };
}

function dateRange(input) {
    if (!input || typeof input !== "object") return null;
    const { stayType, checkIn, checkOut } = input;
    const stay = stays.find(item => item.title === stayType);
    if (!stay || typeof checkIn !== "string" || typeof checkOut !== "string" ||
        !validDate(checkIn) || !validDate(checkOut) || checkIn < todayISO() ||
        (Date.parse(checkOut) - Date.parse(checkIn)) / 86400000 < stay.minimumNights) return null;
    return { stay, checkIn, checkOut };
}

export { validateBooking, dateRange };
