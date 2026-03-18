import type { HotelListing, SearchParams } from "../../types/index.ts";
import { navigate, sleep, withPage } from "../manager.ts";

// ---------------------------------------------------------------------------
// URL builder
// Hotels.com merged with Expedia in 2023. Search URLs use the Expedia format.
// ---------------------------------------------------------------------------

function buildSearchUrl(params: SearchParams): string {
    const url = new URL("https://www.hotels.com/Hotel-Search");
    url.searchParams.set("destination", params.destination);
    url.searchParams.set("startDate", params.checkin);
    url.searchParams.set("endDate", params.checkout);
    // Expedia-family room occupancy format
    url.searchParams.set("rooms[0].adultsCount", String(params.guests));
    url.searchParams.set("sort", "RECOMMENDED");

    if (params.budgetTier === "budget") {
        url.searchParams.set("priceBuckets", "0,150");
    } else if (params.budgetTier === "luxury") {
        url.searchParams.set("priceBuckets", "300,999999");
    } else if (params.maxPricePerNight) {
        url.searchParams.set("priceBuckets", `0,${params.maxPricePerNight}`);
    }

    return url.toString();
}

// ---------------------------------------------------------------------------
// Price parser
// ---------------------------------------------------------------------------

function parsePrice(raw: string): number | null {
    const cleaned = raw.replace(/[^0-9.]/g, "");
    const num = parseFloat(cleaned);
    return isNaN(num) ? null : num;
}

// ---------------------------------------------------------------------------
// Budget tier post-filter
// ---------------------------------------------------------------------------

function matchesBudgetTier(
    price: number,
    tier: SearchParams["budgetTier"]
): boolean {
    if (!tier || price === 0) return true;
    if (tier === "budget") return price <= 150;
    if (tier === "mid-range") return price >= 80 && price <= 400;
    if (tier === "luxury") return price >= 300;
    return true;
}

// ---------------------------------------------------------------------------
// Main scraper
// ---------------------------------------------------------------------------

export async function scrapeHotelsCom(
    params: SearchParams
): Promise<HotelListing[]> {
    const searchUrl = buildSearchUrl(params);

    return withPage(async (page) => {
        try {
            await navigate(page, searchUrl);

            // Hotels.com (Expedia platform) renders cards with data-stid attributes
            await page
                .waitForSelector('[data-stid="lodging-card-responsive"]', {
                    timeout: 15_000,
                })
                .catch(() => null);

            await sleep(1_200);

            const raw = await page.evaluate(() => {
                // Property cards — Hotels.com uses Expedia's UITK component library
                const cards = Array.from(
                    document.querySelectorAll<HTMLElement>(
                        '[data-stid="lodging-card-responsive"]'
                    )
                );

                return cards.map((card) => {
                    // Hotel name — largest heading inside the card
                    const nameEl =
                        card.querySelector<HTMLElement>(
                            '[data-stid="content-hotel-title"]'
                        ) ?? card.querySelector<HTMLElement>("h3, h2");

                    // Price — typically inside a price-summary stid
                    const priceEl =
                        card.querySelector<HTMLElement>('[data-stid="price-summary"]') ??
                        card.querySelector<HTMLElement>('[class*="PriceSummary"]');

                    // Star or guest rating
                    const ratingEl =
                        card.querySelector<HTMLElement>('[data-stid="rating-display"]') ??
                        card.querySelector<HTMLElement>('[class*="GuestRating"]');

                    // Address / neighbourhood
                    const locationEl =
                        card.querySelector<HTMLElement>(
                            '[data-stid="property-neighbourhood"]'
                        ) ?? card.querySelector<HTMLElement>('[class*="Neighbourhood"]');

                    // Link to property page
                    const linkEl = card.querySelector<HTMLAnchorElement>(
                        'a[data-stid="open-hotel-information"]'
                    ) ?? card.querySelector<HTMLAnchorElement>("a[href]");

                    // Amenity badges
                    const amenityEls = Array.from(
                        card.querySelectorAll<HTMLElement>(
                            '[data-stid="amenity-badge"], [class*="AmenityBadge"]'
                        )
                    );

                    return {
                        name: nameEl?.innerText.trim() ?? "",
                        url: linkEl?.href ?? "",
                        price: priceEl?.innerText.trim() ?? "",
                        rating: ratingEl?.innerText.trim() ?? "",
                        location: locationEl?.innerText.trim() ?? "",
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
                    const price = parsePrice(r.price) ?? 0;
                    const ratingMatch = r.rating.match(/[\d.]+/);
                    const rating = ratingMatch ? parseFloat(ratingMatch[0]) : undefined;
                    return {
                        name: r.name,
                        url: r.url || searchUrl,
                        pricePerNight: price,
                        currency: "USD",
                        rating,
                        location: r.location,
                        amenities: r.amenities,
                        source: "hotels.com",
                    };
                })
                .filter((h) => matchesBudgetTier(h.pricePerNight, params.budgetTier));
        } catch (err) {
            console.error(
                "[hotels.com] scrape error:",
                err instanceof Error ? err.message : err
            );
            return [];
        }
    });
}
