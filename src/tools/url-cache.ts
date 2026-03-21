import type { HotelListing } from "../types/index.ts";

// ---------------------------------------------------------------------------
// URL cache
// ---------------------------------------------------------------------------
// Search results are returned to the agent without URLs to save context tokens.
// This module stores the stripped URLs so the agent can retrieve them on demand
// via the get_hotel_link tool.
//
// Key format: "<normalised-name>|<source>"  (e.g. "grand hotel|booking.com")
// ---------------------------------------------------------------------------

const cache = new Map<string, string>();

function cacheKey(name: string, source: string): string {
	return `${name.toLowerCase().trim()}|${source.toLowerCase().trim()}`;
}

export function storeUrls(hotels: HotelListing[]): void {
	for (const hotel of hotels) {
		if (hotel.url) {
			cache.set(cacheKey(hotel.name, hotel.source), hotel.url);
		}
	}
}

/**
 * Look up a hotel URL by name and optional source.
 * If source is omitted, returns the first match across all sources.
 */
export function lookupUrl(name: string, source?: string): string | undefined {
	const normName = name.toLowerCase().trim();

	if (source) {
		return cache.get(cacheKey(name, source));
	}

	// Scan for first matching name regardless of source
	for (const [key, url] of cache) {
		if (key.startsWith(`${normName}|`)) {
			return url;
		}
	}

	return undefined;
}
