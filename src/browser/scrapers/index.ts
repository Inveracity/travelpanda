import type { HotelListing, SearchParams } from "../../types/index.ts";
import { scrapeBooking } from "./booking.ts";
import { scrapeHotelsCom } from "./hotels-com.ts";

export type { HotelListing };

/**
 * Run all active scrapers in parallel and merge results.
 * Individual scraper failures are isolated — a blocked site returns []
 * without preventing results from the other sources.
 *
 * The `params.sites` filter lets the agent (or future UI) target specific
 * sources: ["booking.com", "hotels.com"]
 */
export async function searchAllSites(
    params: SearchParams
): Promise<HotelListing[]> {
    const activeSites = params.sites ?? ["booking.com", "hotels.com"];

    const tasks: Promise<HotelListing[]>[] = [];

    if (activeSites.includes("booking.com")) {
        tasks.push(scrapeBooking(params));
    }
    if (activeSites.includes("hotels.com")) {
        tasks.push(scrapeHotelsCom(params));
    }

    const results = await Promise.allSettled(tasks);

    const merged: HotelListing[] = [];
    for (const result of results) {
        if (result.status === "fulfilled") {
            merged.push(...result.value);
        } else {
            console.error("[scrapers] task rejected:", result.reason);
        }
    }

    // Deduplicate by lowercased name + location so the same hotel from both
    // sites doesn't appear twice. Keep the first (lowest price typically wins
    // since Booking usually returns results sorted by price).
    const seen = new Set<string>();
    return merged.filter((h) => {
        const key = `${h.name.toLowerCase()}|${h.location.toLowerCase()}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}
