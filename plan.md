# Plan: TravelPanda — AI Travel Advisor Hotel Research Tool

## Context
- Wife is a solo travel advisor using Travefy
- Needs to build accommodation pricing matrices (guests × dates × budget tiers)
- No SerpAPI (phone number required) → use Lightpanda headless browser instead
- Stack: Bun + TypeScript, Ollama (qwen3:8b), Lightpanda in Docker, Puppeteer-core

## User Decisions
- Web UI (browser-based chat interface)
- Output: Markdown tables rendered in the UI
- Hotel sources: All (Google Hotels, Booking.com, Hotels.com, Expedia) — agent decides
- Matrix axes: guests × dates × budget tiers (all three)
- Lightpanda: Docker container

## Architecture
- Hono HTTP server (Bun) — REST + SSE for streaming
- Single-page HTML chat UI (vanilla JS, SSE client)
- Ollama JS SDK (`ollama` npm) — agent loop with tool calling
- qwen3:8b (NOT qwen3.5:9b — doesn't exist)
- puppeteer-core → CDP → Lightpanda (ws://localhost:9222)
- docker-compose.yml for Lightpanda

## Project Structure
```
travelpanda/
├── src/
│   ├── server.ts               # Hono server, /chat SSE endpoint, /api/message
│   ├── agent/
│   │   ├── loop.ts             # Ollama agent loop (messages[], tool dispatch)
│   │   └── tools.ts            # Tool JSON schema definitions
│   ├── browser/
│   │   ├── manager.ts          # Lightpanda CDP connection (puppeteer-core)
│   │   └── scrapers/
│   │       ├── google-hotels.ts
│   │       ├── booking.ts
│   │       ├── hotels-com.ts
│   │       └── expedia.ts
│   ├── tools/
│   │   ├── search-hotels.ts    # Calls scrapers, returns hotel list
│   │   ├── hotel-details.ts    # Fetches room types & prices for a specific hotel
│   │   └── build-matrix.ts     # Assembles Markdown pricing matrix
│   └── types/
│       └── index.ts            # Hotel, Room, PricingMatrix, etc.
├── public/
│   └── index.html              # Chat UI (SSE streaming, Markdown rendering)
├── docker-compose.yml          # Lightpanda + optional Ollama
├── index.ts                    # Entry point (starts server)
├── package.json
└── tsconfig.json
```

## Phases

### Phase 1 — Foundation
- Add deps: hono, ollama, puppeteer-core
- Create Hono server with /api/chat endpoint
- Create public/index.html (chat UI with SSE)
- Create agent/loop.ts: basic Ollama chat loop, no tools yet
- Verify: send message, get streamed response in browser

### Phase 2 — Browser Layer
- docker-compose.yml for lightpanda/browser:nightly on port 9222
- browser/manager.ts: connect puppeteer-core to ws://localhost:9222, newPage(), expose navigate/query/click helpers
- Verify: can open google.com and extract page title

### Phase 3 — Hotel Scrapers
- Implement each scraper (google-hotels, booking, hotels-com, expedia)
- Each returns HotelListing[]: name, url, price_per_night, rating, amenities, location
- Search by: destination, checkin, checkout, guests, optional max_price
- Scrapers called in sequence/parallel with fallback if one fails

### Phase 4 — Tool System
- Define 3 Ollama tools in agent/tools.ts:
  1. search_hotels(destination, checkin, checkout, guests, sites?, budget_tier?)
  2. get_hotel_details(url, guest_counts[])
  3. build_pricing_matrix(hotels[], guest_counts[], date_ranges[], budget_tiers[])
- Connect tool calls in agent loop to actual implementations in src/tools/
- Verify: ask agent "find hotels in Paris Oct 5-10 for 4 guests", watch tool calls stream

### Phase 5 — Matrix Builder
- build-matrix.ts: takes hotels × guest_counts × date_ranges → Markdown table
- Render Markdown in UI (use marked.js CDN or simple table renderer)
- Output: copy-pasteable Markdown for Travefy or client emails

### Phase 6 — Polish
- Conversation history: keep messages[] in server session (Map by sessionId)
- Loading indicators in UI for when agent is calling tools
- Error handling: if Lightpanda down → clear error message; if scraper blocked → try next site
- System prompt tuned for travel advisor context

## Key Dependencies
- `hono` — web framework for Bun
- `ollama` — Ollama JS SDK
- `puppeteer-core` — CDP browser control
- `marked` (or CDN) — Markdown → HTML in browser

## Important Notes
- qwen3.5:9b is the correct model name (confirmed by user)
- Puppeteer is preferred over Playwright for Lightpanda compatibility
- Anti-bot: rotating user agents + politeness delays between scrape requests
- No DB needed — conversation history is in-memory per session
