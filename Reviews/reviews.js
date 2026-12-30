const reviewGrid = document.getElementById("review-grid");
const reviewStatus = document.getElementById("review-status");

function escapeHtml(value) {
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function renderReviews(reviews) {
    if (!reviewGrid) {
        return;
    }

    if (!reviews.length) {
        reviewGrid.innerHTML = '<p class="empty-state">No reviews are available yet.</p>';
        reviewStatus.textContent = "Add seeded reviews or connect a live feedback source.";
        return;
    }

    reviewGrid.innerHTML = reviews.map((review) => `
        <article class="quote-card">
            <img class="quote-image" src="${escapeHtml(review.image)}" alt="${escapeHtml(review.alt)}">
            <div class="quote-body">
                <div class="quote-badge">${escapeHtml(review.initials)}</div>
                <div class="quote-stars">${escapeHtml(review.rating)}</div>
                <p>${escapeHtml(review.quote)}</p>
                <div class="quote-footer">
                    <div>
                        <strong>${escapeHtml(review.name)}</strong><br>
                        ${escapeHtml(review.location)}
                    </div>
                    <span>${escapeHtml(review.date)}</span>
                </div>
            </div>
        </article>
    `).join("");

    reviewStatus.textContent = `Showing ${reviews.length} guest review${reviews.length === 1 ? "" : "s"}.`;
}

async function loadReviews() {
    if (!reviewGrid) {
        return;
    }

    reviewStatus.textContent = "Loading guest reviews...";

    try {
        const response = await fetch("/api/reviews");

        if (!response.ok) {
            throw new Error("Unable to load reviews.");
        }

        const payload = await response.json();
        renderReviews(payload.reviews || []);
    } catch {
        reviewStatus.textContent = "Reviews are unavailable right now. Please try again later.";
    }
}

loadReviews();
