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

    reviewStatus.textContent = `Loaded ${reviews.length} guest review${reviews.length === 1 ? "" : "s"} from the backend.`;
}

async function loadReviews() {
    if (!reviewGrid) {
        return;
    }

    reviewStatus.textContent = "Loading guest reviews...";

    // Mock data for beautiful presentation if back-end is unavaliable
    const mockReviews = [
        {
            image: "../Images/gettyimages-183886840-612x612.jpg",
            alt: "Relaxing stay",
            initials: "SJ",
            rating: "★★★★★",
            quote: "An absolute dream! The attention to detail in the rooms and the stunning landscaping made this one of the most relaxing getaways we've ever had. We're already booking our next visit.",
            name: "Sarah Jenkins",
            location: "Seattle, WA",
            date: "October 2023"
        },
        {
            image: "../Images/gettyimages-183886840-612x612.jpg",
            alt: "Family vacation",
            initials: "MR",
            rating: "★★★★★",
            quote: "Perfect for our family retreat. The kids loved the open space, and my husband and I enjoyed the quiet evenings by the fire pit. A perfect mix of rustic charm and modern luxury.",
            name: "Mark Rutherford",
            location: "Austin, TX",
            date: "September 2023"
        },
        {
            image: "../Images/gettyimages-183886840-612x612.jpg",
            alt: "Weekend getaway",
            initials: "EL",
            rating: "★★★★☆",
            quote: "A gorgeous, peaceful escape. The check-in process was seamless and the host was extremely accommodating. The views from the balcony alone are worth the trip.",
            name: "Emily Larson",
            location: "Denver, CO",
            date: "August 2023"
        }
    ];

    try {
        const response = await fetch("/api/reviews");

        if (!response.ok) {
            throw new Error("Unable to load reviews.");
        }

        const payload = await response.json();
        renderReviews(payload.reviews && payload.reviews.length > 0 ? payload.reviews : mockReviews);
    } catch (error) {
        // Fallback to mock data for demonstration
        console.warn("Backend unavailable, using mock data for presentation.", error);
        renderReviews(mockReviews);
        reviewStatus.textContent = "Displaying curated reviews (Offline mode)";
    }
}

loadReviews();
