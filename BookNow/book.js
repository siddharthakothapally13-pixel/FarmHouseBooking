const stayGrid = document.getElementById("stay-grid");
const stayStatus = document.getElementById("stay-status");
const staySearch = document.getElementById("stay-search");

let stays = [];

function escapeHtml(value) {
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function renderStays(list) {
    if (!stayGrid) {
        return;
    }

    if (!list.length) {
        stayGrid.innerHTML = '<p class="empty-state">No stay options match your search right now.</p>';
        stayStatus.textContent = "Try a different search term to explore more stays.";
        return;
    }

    stayGrid.innerHTML = list.map((stay) => {
        const metaMarkup = stay.meta.map((item) => `<span>${escapeHtml(item)}</span>`).join("");

        return `
            <article class="stay-card">
                <img src="${escapeHtml(stay.image)}" alt="${escapeHtml(stay.alt)}">
                <div class="card-body">
                    <span class="tag">${escapeHtml(stay.guests)}</span>
                    <h3 class="card-title">${escapeHtml(stay.title)}</h3>
                    <p>${escapeHtml(stay.description)}</p>
                    <div class="meta-row">${metaMarkup}</div>
                    <div class="price-row">
                        <span>From ${escapeHtml(stay.price)}</span>
                        <a class="button" href="Button/Button.html?stay=${encodeURIComponent(stay.id)}">Book Now</a>
                    </div>
                </div>
            </article>
        `;
    }).join("");

    stayStatus.textContent = `Showing ${list.length} stay option${list.length === 1 ? "" : "s"} from the backend.`;
}

async function loadStays() {
    if (!stayGrid) {
        return;
    }

    stayStatus.textContent = "Loading live stay options...";

    try {
        const response = await fetch("/api/stays");
        const payload = await response.json();

        if (!response.ok) {
            throw new Error(payload.error || "Unable to load stay options.");
        }

        stays = payload.stays || [];
        renderStays(stays);
    } catch (error) {
        stayGrid.innerHTML = '<p class="empty-state">Stay options could not be loaded right now.</p>';
        stayStatus.textContent = error.message;
        stayStatus.classList.add("is-error");
    }
}

if (staySearch) {
    staySearch.addEventListener("input", () => {
        const query = staySearch.value.trim().toLowerCase();

        if (!query) {
            renderStays(stays);
            return;
        }

        const filteredStays = stays.filter((stay) => {
            const searchableText = [stay.title, stay.description, ...(stay.meta || [])].join(" ").toLowerCase();
            return searchableText.includes(query);
        });

        renderStays(filteredStays);
    });
}

loadStays();
