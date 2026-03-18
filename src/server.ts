import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { cors } from "hono/cors";
import { randomUUID } from "node:crypto";
import type { Message } from "ollama";
import { runAgentLoop, type ToolHandlers } from "./agent/loop.ts";
import type { SSEEvent } from "./types/index.ts";

// ---------------------------------------------------------------------------
// In-memory session store
// ---------------------------------------------------------------------------

interface Session {
    id: string;
    messages: Message[];
    createdAt: Date;
}

const sessions = new Map<string, Session>();

function getOrCreateSession(id: string): Session {
    let session = sessions.get(id);
    if (!session) {
        session = { id, messages: [], createdAt: new Date() };
        sessions.set(id, session);
    }
    return session;
}

// ---------------------------------------------------------------------------
// Tool stubs — Phase 4 will replace these with real implementations
// ---------------------------------------------------------------------------

const toolHandlers: ToolHandlers = {
    search_hotels: async (args) => {
        return {
            status: "stub",
            message: "Hotel search tool is not yet implemented. Phase 3 will add real scrapers.",
            args,
        };
    },
    get_hotel_details: async (args) => {
        return {
            status: "stub",
            message: "Hotel details tool is not yet implemented.",
            args,
        };
    },
    build_pricing_matrix: async (args) => {
        return {
            status: "stub",
            message: "Pricing matrix tool is not yet implemented.",
            args,
        };
    },
};

// No tools registered for Phase 1 — agent will only converse
const phaseOneTools: never[] = [];

// ---------------------------------------------------------------------------
// Hono app
// ---------------------------------------------------------------------------

export const app = new Hono();

app.use("*", cors());

// Serve static files from /public
app.use("/*", serveStatic({ root: "./public" }));

// ---------------------------------------------------------------------------
// POST /api/chat
// Accepts { sessionId?, message } and streams SSE back to the client.
// ---------------------------------------------------------------------------

app.post("/api/chat", async (c) => {
    let body: { sessionId?: string; message: string };
    try {
        body = await c.req.json<{ sessionId?: string; message: string }>();
    } catch {
        return c.json({ error: "Invalid JSON body" }, 400);
    }

    const { message, sessionId: incomingSessionId } = body;

    if (!message || typeof message !== "string" || message.trim() === "") {
        return c.json({ error: "message is required" }, 400);
    }

    const sessionId = incomingSessionId ?? randomUUID();
    const session = getOrCreateSession(sessionId);

    // Push the user message into history
    session.messages.push({ role: "user", content: message.trim() });

    // Stream SSE response
    return new Response(
        new ReadableStream({
            async start(controller) {
                const encoder = new TextEncoder();

                const send = (event: SSEEvent) => {
                    const line = `data: ${JSON.stringify({ ...event, sessionId })}\n\n`;
                    controller.enqueue(encoder.encode(line));
                };

                try {
                    await runAgentLoop(
                        session.messages,
                        phaseOneTools,
                        toolHandlers,
                        send
                    );
                } catch (err) {
                    send({
                        type: "error",
                        content:
                            err instanceof Error ? err.message : "Unknown error occurred",
                    });
                } finally {
                    controller.close();
                }
            },
        }),
        {
            headers: {
                "Content-Type": "text/event-stream",
                "Cache-Control": "no-cache",
                Connection: "keep-alive",
                "X-Session-Id": sessionId,
            },
        }
    );
});

// ---------------------------------------------------------------------------
// DELETE /api/chat/:sessionId  — clear conversation history
// ---------------------------------------------------------------------------

app.delete("/api/chat/:sessionId", (c) => {
    const id = c.req.param("sessionId");
    const existed = sessions.delete(id);
    return c.json({ deleted: existed });
});
