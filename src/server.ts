import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { cors } from "hono/cors";
import { randomUUID } from "node:crypto";
import type { Message } from "ollama";
import { runAgentLoop, type ToolHandlers } from "./agent/loop.ts";
import { TOOLS } from "./agent/tools.ts";
import { buildPricingMatrix } from "./tools/build-matrix.ts";
import { searchHotels } from "./tools/search-hotels.ts";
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
// Tool handlers wired to real implementations
// ---------------------------------------------------------------------------

const toolHandlers: ToolHandlers = {
    search_hotels: searchHotels,
    build_pricing_matrix: buildPricingMatrix,
};

// ---------------------------------------------------------------------------
// Hono app
// ---------------------------------------------------------------------------

export const app = new Hono();

app.use("*", cors());

// Health check — useful for verifying the server is up before debugging further
app.get("/api/health", (c) =>
    c.json({ status: "ok", ollamaHost: process.env["OLLAMA_HOST"] ?? "http://localhost:11434" })
);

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

    console.log(`[server] POST /api/chat — sessionId=${sessionId} message="${message.trim().slice(0, 80)}"`);

    // Push the user message into history
    session.messages.push({ role: "user", content: message.trim() });

    // Stream SSE response
    const abortController = new AbortController();

    return new Response(
        new ReadableStream({
            async start(controller) {
                const encoder = new TextEncoder();

                const send = (event: SSEEvent) => {
                    const line = `data: ${JSON.stringify({ ...event, sessionId })}\n\n`;
                    controller.enqueue(encoder.encode(line));
                };

                console.log(`[server] SSE stream opened for sessionId=${sessionId}`);
                try {
                    await runAgentLoop(
                        session.messages,
                        TOOLS,
                        toolHandlers,
                        send,
                        abortController.signal
                    );
                } catch (err) {
                    if ((err as Error)?.name === "AbortError") {
                        console.log(`[server] Request aborted for sessionId=${sessionId}`);
                    } else {
                        console.error(`[server] runAgentLoop threw:`, err);
                        send({
                            type: "error",
                            content:
                                err instanceof Error ? err.message : "Unknown error occurred",
                        });
                    }
                } finally {
                    console.log(`[server] SSE stream closing for sessionId=${sessionId}`);
                    controller.close();
                }
            },
            cancel() {
                // Fires when the client closes the connection (cancel button / navigation)
                console.log(`[server] Client disconnected, aborting sessionId=${sessionId}`);
                abortController.abort();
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
