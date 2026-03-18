import { searchAllSites } from "../browser/scrapers/index.ts";
import type { HotelListing, SearchParams, BudgetTier } from "../types/index.ts";

export async function searchHotels(
    args: Record<string, unknown>
): Promise<HotelListing[]> {
    const params: SearchParams = {
        destination: String(args["destination"] ?? ""),
        checkin: String(args["checkin"] ?? ""),
        checkout: String(args["checkout"] ?? ""),
        guests: Number(args["guests"] ?? 2),
        budgetTier: args["budget_tier"] as BudgetTier | undefined,
        maxPricePerNight: args["max_price_per_night"]
            ? Number(args["max_price_per_night"])
            : undefined,
        sites: Array.isArray(args["sites"])
            ? (args["sites"] as string[])
            : undefined,
    };

    if (!params.destination || !params.checkin || !params.checkout) {
        throw new Error(
            "search_hotels requires destination, checkin, and checkout."
        );
    }

    const results = await searchAllSites(params);

    if (results.length === 0) {
        return [];
    }

    // Return at most 10 results to keep the context window manageable
    return results.slice(0, 10);
}
