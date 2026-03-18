import { searchAllSites } from "../browser/scrapers/index.ts";
import type { BudgetTier, HotelListing, SearchParams } from "../types/index.ts";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface MatrixParams {
    destination: string;
    checkin: string;
    checkout: string;
    guestCounts: number[];
    budgetTier?: BudgetTier;
    maxPricePerNight?: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatPrice(hotel: HotelListing | undefined): string {
    if (!hotel || hotel.pricePerNight <= 0) return "—";
    return `$${hotel.pricePerNight}/night`;
}

function nightCount(checkin: string, checkout: string): number {
    const ms = new Date(checkout).getTime() - new Date(checkin).getTime();
    return Math.max(1, Math.round(ms / 86_400_000));
}

function formatTotalPrice(hotel: HotelListing | undefined, nights: number): string {
    if (!hotel || hotel.pricePerNight <= 0) return "—";
    const total = hotel.pricePerNight * nights;
    return `$${hotel.pricePerNight}/nt · $${total} total`;
}

function starRating(hotel: HotelListing | undefined): string {
    if (!hotel?.rating) return "";
    return ` ⭐ ${hotel.rating}`;
}

// ---------------------------------------------------------------------------
// Main builder
// ---------------------------------------------------------------------------

export async function buildPricingMatrix(
    args: Record<string, unknown>
): Promise<string> {
    const params: MatrixParams = {
        destination: String(args["destination"] ?? ""),
        checkin: String(args["checkin"] ?? ""),
        checkout: String(args["checkout"] ?? ""),
        guestCounts: Array.isArray(args["guest_counts"])
            ? (args["guest_counts"] as number[]).map(Number)
            : [2],
        budgetTier: args["budget_tier"] as BudgetTier | undefined,
        maxPricePerNight: args["max_price_per_night"]
            ? Number(args["max_price_per_night"])
            : undefined,
    };

    if (!params.destination || !params.checkin || !params.checkout) {
        throw new Error(
            "build_pricing_matrix requires destination, checkin, and checkout."
        );
    }

    const nights = nightCount(params.checkin, params.checkout);

    // Run a search for each guest count in parallel
    const searchTasks = params.guestCounts.map((guests) => {
        const searchParams: SearchParams = {
            destination: params.destination,
            checkin: params.checkin,
            checkout: params.checkout,
            guests,
            budgetTier: params.budgetTier,
            maxPricePerNight: params.maxPricePerNight,
        };
        return searchAllSites(searchParams);
    });

    const settled = await Promise.allSettled(searchTasks);

    // Map: hotelName → (guests → HotelListing)
    const matrix = new Map<string, Map<number, HotelListing>>();
    // Track hotel source ordering (first guest count that returned it)
    const hotelOrder: string[] = [];

    settled.forEach((result, i) => {
        if (result.status === "rejected") {
            console.error(
                `[build-matrix] search for ${params.guestCounts[i]} guests failed:`,
                result.reason
            );
            return;
        }
        const guests = params.guestCounts[i]!;
        result.value.slice(0, 12).forEach((hotel) => {
            if (!matrix.has(hotel.name)) {
                matrix.set(hotel.name, new Map());
                hotelOrder.push(hotel.name);
            }
            matrix.get(hotel.name)!.set(guests, hotel);
        });
    });

    if (matrix.size === 0) {
        return (
            `No hotels found for **${params.destination}** ` +
            `(${params.checkin} → ${params.checkout}` +
            `${params.budgetTier ? `, ${params.budgetTier}` : ""}).\n\n` +
            "The sites may have blocked the request. Try again or adjust the search criteria."
        );
    }

    // ---------------------------------------------------------------------------
    // Build Markdown table
    // ---------------------------------------------------------------------------
    const guestHeaders = params.guestCounts.map(
        (g) => `${g} Guest${g !== 1 ? "s" : ""}`
    );
    const headers = ["Hotel", "Location", "Source", ...guestHeaders];
    const dividers = headers.map(() => "---");

    const rows = hotelOrder.map((name) => {
        const byGuests = matrix.get(name)!;
        // Use the first available entry for static columns
        const anchor =
            byGuests.get(params.guestCounts[0]!) ??
            byGuests.values().next().value!;

        const priceCols = params.guestCounts.map((g) => {
            const h = byGuests.get(g);
            return nights > 1 ? formatTotalPrice(h, nights) : formatPrice(h);
        });

        return [
            `[${name}](${anchor.url})${starRating(anchor)}`,
            anchor.location || "—",
            anchor.source,
            ...priceCols,
        ];
    });

    // Sort by price of the first guest count (cheapest first), unknowns last
    rows.sort((a, b) => {
        const aRaw = (a[3] ?? "").replace(/\$|\/nt.*$/g, "").replace(/,/g, "");
        const bRaw = (b[3] ?? "").replace(/\$|\/nt.*$/g, "").replace(/,/g, "");
        const aPrice = parseFloat(aRaw) || 999_999;
        const bPrice = parseFloat(bRaw) || 999_999;
        return aPrice - bPrice;
    });

    const tableLines = [
        `| ${headers.join(" | ")} |`,
        `| ${dividers.join(" | ")} |`,
        ...rows.map((r) => `| ${r.join(" | ")} |`),
    ];

    const tierLabel = params.budgetTier ? `  ·  **Budget tier:** ${params.budgetTier}` : "";
    const nightLabel = `${nights} night${nights !== 1 ? "s" : ""}`;

    return [
        `## Pricing Matrix — ${params.destination}`,
        `**Dates:** ${params.checkin} → ${params.checkout} (${nightLabel})${tierLabel}`,
        "",
        ...tableLines,
        "",
        `_${matrix.size} hotel${matrix.size !== 1 ? "s" : ""} found across ${params.guestCounts.length} guest count${params.guestCounts.length !== 1 ? "s" : ""}._`,
    ].join("\n");
}
