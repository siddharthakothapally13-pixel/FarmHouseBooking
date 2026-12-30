const galleryGrid = document.getElementById("gallery-grid");
const galleryStatus = document.getElementById("gallery-status");

function escapeHtml(value) {
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function renderGallery(items) {
    if (!galleryGrid) {
        return;
    }

    if (!items.length) {
        galleryGrid.innerHTML = '<p class="empty-state">No gallery images are available yet.</p>';
        galleryStatus.textContent = "Add gallery data to populate this section.";
        return;
    }

    galleryGrid.innerHTML = items.map((item) => `
        <figure class="gallery-card">
            <img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.alt)}">
            <figcaption>${escapeHtml(item.caption)}</figcaption>
        </figure>
    `).join("");

    galleryStatus.textContent = `Loaded ${items.length} gallery image${items.length === 1 ? "" : "s"} from the backend.`;
}

async function loadGallery() {
    if (!galleryGrid) {
        return;
    }

    galleryStatus.textContent = "Loading gallery images...";

    try {
        const response = await fetch("/api/gallery");
        const payload = await response.json();

        if (!response.ok) {
            throw new Error(payload.error || "Unable to load the gallery.");
        }

        renderGallery(payload.gallery || []);
    } catch (error) {
        galleryGrid.innerHTML = '<p class="empty-state">Gallery images could not be loaded right now.</p>';
        galleryStatus.textContent = error.message;
        galleryStatus.classList.add("is-error");
    }
}

loadGallery();
