import type { Tool } from "ollama";

export const TOOLS: Tool[] = [
    {
        type: "function",
        function: {
            name: "search_hotels",
            description:
                "Search for hotels on Booking.com and Hotels.com for a given destination, dates, and number of guests. " +
                "Returns a list of matching hotels with nightly prices, ratings, and amenities. " +
                "Use this when the client has a fixed party size and you want to see what's available.",
            parameters: {
                type: "object",
                properties: {
                    destination: {
                        type: "string",
                        description:
                            "City, region, or address to search — e.g. 'Rome, Italy' or 'Cancun'.",
                    },
                    checkin: {
                        type: "string",
                        description: "Check-in date in YYYY-MM-DD format.",
                    },
                    checkout: {
                        type: "string",
                        description: "Check-out date in YYYY-MM-DD format.",
                    },
                    guests: {
                        type: "number",
                        description: "Number of adult guests.",
                    },
                    budget_tier: {
                        type: "string",
                        enum: ["budget", "mid-range", "luxury"],
                        description:
                            "Optional price tier. budget = under $150/night, mid-range = $80–$400/night, luxury = $300+/night.",
                    },
                    max_price_per_night: {
                        type: "number",
                        description: "Optional hard cap on nightly rate in USD.",
                    },
                    sites: {
                        type: "array",
                        items: { type: "string" },
                        description:
                            "Optional subset of sites to query. Defaults to both ['booking.com', 'hotels.com'].",
                    },
                },
                required: ["destination", "checkin", "checkout", "guests"],
            },
        },
    },
    {
        type: "function",
        function: {
            name: "build_pricing_matrix",
            description:
                "Search hotels for multiple guest counts and produce a Markdown pricing matrix table. " +
                "Use this when the client's party size is unknown or you want to compare costs for different group sizes. " +
                "Rows are hotels, columns are guest counts. " +
                "The table can be copied directly into Travefy or a client email.",
            parameters: {
                type: "object",
                properties: {
                    destination: {
                        type: "string",
                        description: "City or region to search.",
                    },
                    checkin: {
                        type: "string",
                        description: "Check-in date in YYYY-MM-DD format.",
                    },
                    checkout: {
                        type: "string",
                        description: "Check-out date in YYYY-MM-DD format.",
                    },
                    guest_counts: {
                        type: "array",
                        items: { type: "number" },
                        description:
                            "List of guest counts to compare side-by-side, e.g. [2, 4, 6].",
                    },
                    budget_tier: {
                        type: "string",
                        enum: ["budget", "mid-range", "luxury"],
                        description: "Optional price tier filter applied to all searches.",
                    },
                    max_price_per_night: {
                        type: "number",
                        description: "Optional maximum nightly rate in USD.",
                    },
                },
                required: ["destination", "checkin", "checkout", "guest_counts"],
            },
        },
    },
];
