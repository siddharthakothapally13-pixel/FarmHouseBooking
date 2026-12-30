const bookingForm = document.getElementById("booking-form");
const bookingStatus = document.getElementById("booking-status");
const submitButton = bookingForm ? bookingForm.querySelector('button[type="submit"]') : null;

if (bookingForm && bookingStatus && submitButton) {
    bookingForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        const formData = new FormData(bookingForm);
        const payload = {
            guestName: formData.get("guest-name"),
            guestEmail: formData.get("guest-email"),
            checkIn: formData.get("check-in"),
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

            bookingStatus.textContent = `${result.booking.guestName}, your booking was saved successfully. Reference ${result.booking.id}.`;
            bookingForm.reset();

        } catch (error) {
            bookingStatus.classList.add("is-error");
            bookingStatus.textContent = error.message;
        } finally {
            submitButton.disabled = false;
        }
    });
}
