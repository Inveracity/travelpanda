import type { Message } from "ollama";

export interface ChatSession {
    id: string;
    messages: Message[];
    createdAt: Date;
}

export interface HotelListing {
    name: string;
    url: string;
    pricePerNight: number;
    currency: string;
    rating?: number;
    starRating?: number;
    location: string;
    amenities: string[];
    source: string;
}

export interface RoomOption {
    roomType: string;
    maxOccupancy: number;
    pricePerNight: number;
    currency: string;
    bedType?: string;
}

export interface HotelDetails extends HotelListing {
    rooms: RoomOption[];
    description?: string;
    address?: string;
}

export interface MatrixCell {
    price: number | null;
    currency: string;
    available: boolean;
}

export interface PricingMatrix {
    destination: string;
    checkin: string;
    checkout: string;
    hotels: string[];
    guestCounts: number[];
    cells: MatrixCell[][];
}

export type BudgetTier = "budget" | "mid-range" | "luxury";

export interface SearchParams {
    destination: string;
    checkin: string;
    checkout: string;
    guests: number;
    budgetTier?: BudgetTier;
    maxPricePerNight?: number;
    sites?: string[];
}

export interface SSEEvent {
    type: "token" | "tool_call" | "tool_result" | "done" | "error";
    content: string;
}
