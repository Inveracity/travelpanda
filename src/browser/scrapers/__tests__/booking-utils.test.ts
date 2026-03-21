import { describe, expect, it } from "vitest";
import {
	detectCurrency,
	matchesBudgetTier,
	parsePrice,
} from "../booking-utils.ts";

// ---------------------------------------------------------------------------
// parsePrice
// ---------------------------------------------------------------------------

describe("parsePrice", () => {
	it("returns null for empty string", () => {
		expect(parsePrice("")).toBeNull();
	});

	it("returns null for non-numeric string", () => {
		expect(parsePrice("N/A")).toBeNull();
	});

	it("parses plain integer", () => {
		expect(parsePrice("750")).toBe(750);
	});

	it("parses US format with comma thousands separator", () => {
		expect(parsePrice("1,234")).toBe(1234);
	});

	it("parses US format with comma thousands separator and decimal", () => {
		expect(parsePrice("1,234.56")).toBe(1234.56);
	});

	it("parses European format with period thousands separator", () => {
		expect(parsePrice("1.234")).toBe(1234);
	});

	it("parses European format with period thousands separator and comma decimal", () => {
		expect(parsePrice("1.234,56")).toBe(1234.56);
	});

	it("strips currency symbols before parsing", () => {
		expect(parsePrice("DKK 1.499")).toBe(1499);
		expect(parsePrice("kr 1.499")).toBe(1499);
		expect(parsePrice("€1.234,50")).toBe(1234.5);
		expect(parsePrice("$1,299.00")).toBe(1299);
		expect(parsePrice("£999.99")).toBe(999.99);
	});

	it("handles multiline price text as booking.com returns", () => {
		// Booking often returns "DKK\n1.499" or "1.499\nDKK"
		expect(parsePrice("DKK\n1.499")).toBe(1499);
	});

	it("handles price with surrounding whitespace", () => {
		expect(parsePrice("  1,499  ")).toBe(1499);
	});
});

// ---------------------------------------------------------------------------
// detectCurrency
// ---------------------------------------------------------------------------

describe("detectCurrency", () => {
	it("detects DKK by ISO code", () => {
		expect(detectCurrency("DKK 1.499")).toBe("DKK");
	});

	it("detects DKK by 'kr' symbol", () => {
		expect(detectCurrency("1.499 kr")).toBe("DKK");
	});

	it("detects SEK by ISO code", () => {
		expect(detectCurrency("SEK 1.299")).toBe("SEK");
	});

	it("detects NOK by ISO code", () => {
		expect(detectCurrency("NOK 999")).toBe("NOK");
	});

	it("detects EUR by ISO code", () => {
		expect(detectCurrency("EUR 120")).toBe("EUR");
	});

	it("detects EUR by euro sign", () => {
		expect(detectCurrency("€ 120")).toBe("EUR");
	});

	it("detects GBP by ISO code", () => {
		expect(detectCurrency("GBP 99")).toBe("GBP");
	});

	it("detects GBP by pound sign", () => {
		expect(detectCurrency("£99")).toBe("GBP");
	});

	it("detects USD by ISO code", () => {
		expect(detectCurrency("USD 149")).toBe("USD");
	});

	it("detects USD by dollar sign", () => {
		expect(detectCurrency("$149")).toBe("USD");
	});

	it("falls back to USD for unrecognised text", () => {
		expect(detectCurrency("149")).toBe("USD");
	});

	it("is case-insensitive for ISO codes", () => {
		expect(detectCurrency("dkk 1.499")).toBe("DKK");
	});

	// DKK must take priority over 'kr' when both appear
	it("ISO code takes priority over symbol", () => {
		expect(detectCurrency("DKK 1.499 kr")).toBe("DKK");
	});
});

// ---------------------------------------------------------------------------
// matchesBudgetTier
// ---------------------------------------------------------------------------

describe("matchesBudgetTier", () => {
	it("returns true when no tier is specified", () => {
		expect(matchesBudgetTier(500, undefined, "USD")).toBe(true);
	});

	it("returns true when price is 0 (unknown)", () => {
		expect(matchesBudgetTier(0, "budget", "USD")).toBe(true);
	});

	// Non-USD currencies skip all USD-based checks
	it("always returns true for DKK regardless of price", () => {
		expect(matchesBudgetTier(200, "budget", "DKK")).toBe(true);
		expect(matchesBudgetTier(10000, "budget", "DKK")).toBe(true);
		expect(matchesBudgetTier(50, "luxury", "DKK")).toBe(true);
	});

	it("always returns true for EUR regardless of price", () => {
		expect(matchesBudgetTier(800, "budget", "EUR")).toBe(true);
	});

	// USD budget tier: ≤ $150/night
	it("accepts budget USD price within range", () => {
		expect(matchesBudgetTier(99, "budget", "USD")).toBe(true);
		expect(matchesBudgetTier(150, "budget", "USD")).toBe(true);
	});

	it("rejects budget USD price above range", () => {
		expect(matchesBudgetTier(151, "budget", "USD")).toBe(false);
		expect(matchesBudgetTier(400, "budget", "USD")).toBe(false);
	});

	// USD mid-range tier: $80–$400/night
	it("accepts mid-range USD price within range", () => {
		expect(matchesBudgetTier(80, "mid-range", "USD")).toBe(true);
		expect(matchesBudgetTier(200, "mid-range", "USD")).toBe(true);
		expect(matchesBudgetTier(400, "mid-range", "USD")).toBe(true);
	});

	it("rejects mid-range USD price outside range", () => {
		expect(matchesBudgetTier(50, "mid-range", "USD")).toBe(false);
		expect(matchesBudgetTier(500, "mid-range", "USD")).toBe(false);
	});

	// USD luxury tier: ≥ $300/night
	it("accepts luxury USD price within range", () => {
		expect(matchesBudgetTier(300, "luxury", "USD")).toBe(true);
		expect(matchesBudgetTier(1000, "luxury", "USD")).toBe(true);
	});

	it("rejects luxury USD price below range", () => {
		expect(matchesBudgetTier(299, "luxury", "USD")).toBe(false);
	});
});
