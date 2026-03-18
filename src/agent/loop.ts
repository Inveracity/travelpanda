import { Ollama } from "ollama";
import type { Message, Tool } from "ollama";
import type { SSEEvent } from "../types/index.ts";

const MODEL = "qwen3.5:9b";
const OLLAMA_HOST = process.env["OLLAMA_HOST"] ?? "http://localhost:11434";

console.log(`[loop] Ollama host: ${OLLAMA_HOST}`);

const ollama = new Ollama({ host: OLLAMA_HOST });

/**
 * A callback invoked for each SSE event produced during the agent loop.
 * The caller (server) is responsible for writing these to the response stream.
 */
// ---------------------------------------------------------------------------
// Think-block stripper
// qwen3.5 emits <think>…</think> reasoning tokens inline in the stream.
// We buffer and discard everything inside those tags before forwarding.
// ---------------------------------------------------------------------------

function makeThinkStripper() {
    let insideThink = false;
    let buf = "";

    return function strip(chunk: string): string {
        buf += chunk;
        let out = "";

        while (buf.length > 0) {
            if (insideThink) {
                const end = buf.indexOf("</think>");
                if (end === -1) {
                    // End tag not yet arrived — keep buffering
                    // But keep at most the last 8 chars so we can detect a split tag
                    buf = buf.slice(-7);
                    break;
                }
                // Discard everything up to and including </think>
                buf = buf.slice(end + 8);
                insideThink = false;
            } else {
                const start = buf.indexOf("<think>");
                if (start === -1) {
                    out += buf;
                    buf = "";
                    break;
                }
                out += buf.slice(0, start);
                buf = buf.slice(start + 7);
                insideThink = true;
            }
        }

        return out;
    };
}

export type StreamCallback = (event: SSEEvent) => void;
export type ToolHandlers = Record<
    string,
    (args: Record<string, unknown>) => Promise<unknown>
>;

/**
 * System prompt tuned for a solo travel advisor.
 */
const SYSTEM_PROMPT = `You are TravelPanda, an AI assistant for a professional solo travel advisor.
Your role is to help research and compare hotel accommodations for clients.
You have access to tools that can search hotel sites and build pricing matrices.

Today's date is {TODAY}.

Guidelines:
- Always ask for destination, travel dates, and number of guests if not provided.
- When building pricing matrices, clearly label rows (hotels) and columns (guests / dates / budget tiers).
- Present results as Markdown tables so they can be copied into Travefy or client emails.
- Be concise and professional — your user is the advisor, not the end client.
- If a tool returns an error, explain what went wrong and suggest alternatives.`;

/**
 * Run the agent loop for a single user turn.
 * Streams tokens and tool events back via `onEvent`.
 * Mutates `messages` in place so the caller can persist conversation history.
 */
export async function runAgentLoop(
    messages: Message[],
    tools: Tool[],
    handlers: ToolHandlers,
    onEvent: StreamCallback,
    signal?: AbortSignal
): Promise<void> {
    // Build history with system prompt (date injected fresh each call)
    const today = new Date().toLocaleDateString("en-US", {
        weekday: "long", year: "numeric", month: "long", day: "numeric",
    });
    const systemContent = SYSTEM_PROMPT.replace("{TODAY}", today);

    const history: Message[] = [
        { role: "system", content: systemContent },
        ...messages,
    ];

    console.log(`[loop] Starting agent loop — ${messages.length} message(s) in history, ${tools.length} tool(s) available`);

    // Per-turn think-stripper — resets each iteration so partial tags don't leak
    let stripThink = makeThinkStripper();

    // Guard flag: once the SSE controller is closed we must stop writing
    let streamClosed = false;
    const safeSend = (event: SSEEvent) => {
        if (streamClosed) return;
        try {
            onEvent(event);
        } catch {
            streamClosed = true;
        }
    };

    const cancelled = () => signal?.aborted ?? false;

    let iterations = 0;
    const MAX_ITERATIONS = 10;

    while (iterations < MAX_ITERATIONS) {
        if (cancelled()) { console.log("[loop] Aborted before iteration"); break; }
        iterations++;
        console.log(`[loop] Iteration ${iterations} — calling ollama.chat (model=${MODEL})`);

        let stream;
        try {
            stream = await ollama.chat({
                model: MODEL,
                messages: history,
                tools: tools.length > 0 ? tools : undefined,
                stream: true,
            });
        } catch (err) {
            console.error(`[loop] ollama.chat() failed:`, err);
            throw err;
        }

        console.log(`[loop] Stream opened, reading chunks…`);

        // Accumulate the full assistant message as we stream tokens
        let fullContent = "";
        let toolCalls: Message["tool_calls"] = undefined;
        let chunkCount = 0;
        stripThink = makeThinkStripper(); // fresh stripper for each iteration

        for await (const chunk of stream) {
            if (cancelled()) { console.log("[loop] Aborted mid-stream"); break; }
            chunkCount++;
            const msg = chunk.message;

            if (msg.content) {
                const visible = stripThink(msg.content);
                fullContent += msg.content; // keep full content for history
                if (visible) {
                    safeSend({ type: "token", content: visible });
                }
            }

            // Tool calls only appear on the final chunk
            if (msg.tool_calls && msg.tool_calls.length > 0) {
                toolCalls = msg.tool_calls;
            }
        }

        console.log(`[loop] Stream done — ${chunkCount} chunk(s), ${fullContent.length} chars, toolCalls=${toolCalls?.length ?? 0}`);

        // Push the full assistant message into history (and caller's array)
        const assistantMessage: Message = {
            role: "assistant",
            content: fullContent,
            tool_calls: toolCalls,
        };
        history.push(assistantMessage);
        messages.push(assistantMessage);

        // If no tool calls were requested, or we were cancelled, the model is done
        if (!toolCalls || toolCalls.length === 0 || cancelled()) {
            break;
        }

        // Execute each tool call and push results back into history
        for (const call of toolCalls) {
            if (cancelled()) { console.log("[loop] Aborted before tool call"); break; }
            const { name, arguments: args } = call.function;

            console.log(`[loop] Tool call: ${name}`, args);

            onEvent({
                type: "tool_call",
                content: JSON.stringify({ tool: name, args }),
            });

            let resultContent: string;
            try {
                const handler = handlers[name];
                if (!handler) {
                    throw new Error(`No handler registered for tool: ${name}`);
                }
                const result = await handler(args as Record<string, unknown>);
                resultContent = JSON.stringify(result);
                console.log(`[loop] Tool ${name} succeeded, result length=${resultContent.length}`);
            } catch (err) {
                console.error(`[loop] Tool ${name} threw:`, err);
                resultContent = JSON.stringify({
                    error: err instanceof Error ? err.message : String(err),
                });
            }

            safeSend({ type: "tool_result", content: resultContent });

            const toolResultMessage: Message = {
                role: "tool",
                content: resultContent,
            };
            history.push(toolResultMessage);
            messages.push(toolResultMessage);
        }
    }

    console.log(`[loop] Agent loop complete after ${iterations} iteration(s)`);
    safeSend({ type: "done", content: "" });
}
