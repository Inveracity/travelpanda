import { lookupUrl } from "./url-cache.ts";

export async function getHotelLink(
	args: Record<string, unknown>,
): Promise<string> {
	const name = String(args.name ?? "").trim();
	const source = args.source ? String(args.source).trim() : undefined;

	if (!name) {
		throw new Error("get_hotel_link requires a hotel name.");
	}

	const url = lookupUrl(name, source);

	if (!url) {
		return (
			`No link found for "${name}"` +
			`${source ? ` on ${source}` : ""}. ` +
			"Run a hotel search first so links can be cached."
		);
	}

	return url;
}
