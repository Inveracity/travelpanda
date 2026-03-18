import type { HotelListing, SearchParams } from "../../types/index.ts";
import { navigate, sleep, withPage } from "../manager.ts";

// ---------------------------------------------------------------------------
// URL builder
// ---------------------------------------------------------------------------

function buildSearchUrl(params: SearchParams): string {
    const url = new URL("https://www.booking.com/searchresults.html");
    url.searchParams.set("ss", params.destination);
    url.searchParams.set("checkin", params.checkin);
    url.searchParams.set("checkout", params.checkout);
    url.searchParams.set("group_adults", String(params.guests));
    url.searchParams.set("no_rooms", "1");
    url.searchParams.set("lang", "en-us");

    // Apply budget price filter via Booking's nflt param (USD)
    if (params.budgetTier === "budget") {
        url.searchParams.set("nflt", "price%3DUSD-0-150-1");
    } else if (params.budgetTier === "luxury") {
        url.searchParams.set("nflt", "price%3DUSD-300-max-1");
    } else if (params.maxPricePerNight) {
        url.searchParams.set(
            "nflt",
            `price%3DUSD-0-${params.maxPricePerNight}-1`
        );
    }

    return url.toString();
}

// ---------------------------------------------------------------------------
// Price parser — strips currency symbols, commas, whitespace
// ---------------------------------------------------------------------------

function parsePrice(raw: string): number | null {
    const cleaned = raw.replace(/[^0-9.]/g, "");
    const num = parseFloat(cleaned);
    return isNaN(num) ? null : num;
}

// ---------------------------------------------------------------------------
// Budget tier post-filter
// ---------------------------------------------------------------------------

function matchesBudgetTier(price: number, tier: SearchParams["budgetTier"]): boolean {
    if (!tier || price === 0) return true;
    if (tier === "budget") return price <= 150;
    if (tier === "mid-range") return price >= 80 && price <= 400;
    if (tier === "luxury") return price >= 300;
    return true;
}

// ---------------------------------------------------------------------------
// Main scraper
// ---------------------------------------------------------------------------

export async function scrapeBooking(
    params: SearchParams
): Promise<HotelListing[]> {
    const searchUrl = buildSearchUrl(params);

    return withPage(async (page) => {
        try {
            // Visit the homepage first so Booking.com's bot-challenge JS can run
            // and set its session cookie (_abck / cf_clearance). Without this,
            // the search-results page renders only the shell — no hotel cards.
            await page.goto("https://www.booking.com/", {
                waitUntil: "domcontentloaded",
                timeout: 30_000,
            });
            await sleep(3_000); // let challenge JS execute and redirect

            await navigate(page, searchUrl);

            // Wait for at least one property card to render
            await page
                .waitForSelector('[data-testid="property-card"]', { timeout: 25_000 })
                .catch(() => null); // don't throw if cards never appear

            // Give JS a moment to finish populating prices
            await sleep(2_000);

            const raw = await page.evaluate(() => {
                const cards = Array.from(
                    document.querySelectorAll('[data-testid="property-card"]')
                );

                return cards.map((card) => {
                    const nameEl = card.querySelector<HTMLElement>(
                        '[data-testid="title"]'
                    );
                    const priceEl =
                        card.querySelector<HTMLElement>(
                            '[data-testid="price-and-discounted-price"]'
                        ) ?? card.querySelector<HTMLElement>('[data-testid="price"]');
                    const ratingEl = card.querySelector<HTMLElement>(
                        '[data-testid="review-score"]'
                    );
                    const addressEl = card.querySelector<HTMLElement>(
                        '[data-testid="address"]'
                    );
                    const linkEl =
                        card.querySelector<HTMLAnchorElement>(
                            'a[data-testid="title-link"]'
                        ) ?? card.querySelector<HTMLAnchorElement>("h3 a");

                    // Amenities are shown as small badge/label elements
                    const amenityEls = Array.from(
                        card.querySelectorAll<HTMLElement>(
                            '[data-testid="facility-badge"], [data-testid="property-card-amenity"]'
                        )
                    );

                    return {
                        name: nameEl?.innerText.trim() ?? "",
                        url: linkEl?.href ?? "",
                        price: priceEl?.innerText.trim() ?? "",
                        rating: ratingEl?.innerText.trim() ?? "",
                        location: addressEl?.innerText.trim() ?? "",
                        amenities: amenityEls
                            .map((el) => el.innerText.trim())
                            .filter(Boolean),
                    };
                });
            });

            return raw
                .filter((r) => r.name.length > 0)
                .slice(0, 12)
                .map((r): HotelListing => {
                    const totalPrice = parsePrice(r.price) ?? 0;
                    // Booking.com shows total stay price — divide by nights
                    const checkIn = new Date(params.checkin);
                    const checkOut = new Date(params.checkout);
                    const nights = Math.max(1, Math.round((checkOut.getTime() - checkIn.getTime()) / 86_400_000));
                    const pricePerNight = totalPrice > 0 ? Math.round(totalPrice / nights) : 0;
                    // Rating on Booking is usually "8.5\nExcellent" — take first number
                    const ratingMatch = r.rating.match(/[\d.]+/);
                    const rating = ratingMatch ? parseFloat(ratingMatch[0]) : undefined;
                    return {
                        name: r.name,
                        url: r.url || searchUrl,
                        pricePerNight,
                        currency: "USD",
                        rating,
                        location: r.location,
                        amenities: r.amenities,
                        source: "booking.com",
                    };
                })
                .filter((h) => matchesBudgetTier(h.pricePerNight, params.budgetTier));
        } catch (err) {
            console.error(
                "[booking.com] scrape error:",
                err instanceof Error ? err.message : err
            );
            return [];
        }
    });
}
