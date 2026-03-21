import type { SearchParams } from "../../types/index.ts";

// ---------------------------------------------------------------------------
// Price parser — handles both US (1,234.56) and EU (1.234,56) number formats
// ---------------------------------------------------------------------------

export function parsePrice(raw: string): number | null {
	let s = raw.replace(/[^0-9.,]/g, "").trim();
	if (!s) return null;

	const hasComma = s.includes(",");
	const hasPeriod = s.includes(".");

	if (hasComma && hasPeriod) {
		// Both separators present — whichever comes last is the decimal.
		// US:  1,234.56  →  period last  →  remove commas
		// EU:  1.234,56  →  comma last   →  remove periods, swap comma→period
		const lastComma = s.lastIndexOf(",");
		const lastPeriod = s.lastIndexOf(".");
		if (lastComma > lastPeriod) {
			s = s.replace(/\./g, "").replace(",", ".");
		} else {
			s = s.replace(/,/g, "");
		}
	} else if (hasComma) {
		// Only comma present: "1,234" (thousands) vs "1,5" (decimal)
		const trailingDigits = s.slice(s.lastIndexOf(",") + 1);
		if (trailingDigits.length === 3) {
			s = s.replace(/,/g, ""); // thousands separator
		} else {
			s = s.replace(",", "."); // decimal comma
		}
	} else if (hasPeriod) {
		// Only period present: "1.234" (EU thousands) vs "1.5" (decimal)
		const trailingDigits = s.slice(s.lastIndexOf(".") + 1);
		if (trailingDigits.length === 3) {
			s = s.replace(/\./g, ""); // thousands separator
		}
		// else: decimal period — keep as-is
	}

	const num = parseFloat(s);
	return Number.isNaN(num) ? null : num;
}

// ---------------------------------------------------------------------------
// Currency detector — infers ISO 4217 code from raw price text
// ---------------------------------------------------------------------------

export function detectCurrency(priceText: string): string {
	if (/\bDKK\b/i.test(priceText)) return "DKK";
	if (/\bSEK\b/i.test(priceText)) return "SEK";
	if (/\bNOK\b/i.test(priceText)) return "NOK";
	if (/\bEUR\b/i.test(priceText)) return "EUR";
	if (/\bGBP\b/i.test(priceText)) return "GBP";
	if (/\bUSD\b/i.test(priceText)) return "USD";
	if (/€/.test(priceText)) return "EUR";
	if (/£/.test(priceText)) return "GBP";
	if (/kr/i.test(priceText)) return "DKK"; // Scandinavian default
	if (/\$/.test(priceText)) return "USD";
	return "USD"; // fallback
}

// ---------------------------------------------------------------------------
// Budget tier post-filter (USD thresholds only; other currencies skip check)
// ---------------------------------------------------------------------------

export function matchesBudgetTier(
	price: number,
	tier: SearchParams["budgetTier"],
	currency: string,
): boolean {
	if (!tier || price === 0) return true;
	// Thresholds are expressed in USD — skip filter for other currencies to
	// avoid incorrectly rejecting results (e.g. DKK prices are ~7x higher).
	if (currency !== "USD") return true;
	if (tier === "budget") return price <= 150;
	if (tier === "mid-range") return price >= 80 && price <= 400;
	if (tier === "luxury") return price >= 300;
	return true;
}
