import { Ollama } from "ollama";
import type { Message, Tool } from "ollama";
import type { SSEEvent } from "../types/index.ts";

const MODEL = "qwen3.5:9b";

const ollama = new Ollama({
    host: process.env["OLLAMA_HOST"] ?? "http://localhost:11434",
});

/**
 * A callback invoked for each SSE event produced during the agent loop.
 * The caller (server) is responsible for writing these to the response stream.
 */
export type StreamCallback = (event: SSEEvent) => void;

/**
 * A tool handler maps a tool name to its implementation.
 * Returns a value that will be serialised as JSON and sent back to the model.
 */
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
    onEvent: StreamCallback
): Promise<void> {
    // Prepend system prompt if this is the first turn
    const history: Message[] =
        messages.length === 1
            ? [{ role: "system", content: SYSTEM_PROMPT }, ...messages]
            : messages;

    let iterations = 0;
    const MAX_ITERATIONS = 10; // prevent infinite loops

    while (iterations < MAX_ITERATIONS) {
        iterations++;

        const stream = await ollama.chat({
            model: MODEL,
            messages: history,
            tools: tools.length > 0 ? tools : undefined,
            stream: true,
        });

        // Accumulate the full assistant message as we stream tokens
        let fullContent = "";
        let toolCalls: Message["tool_calls"] = undefined;

        for await (const chunk of stream) {
            const msg = chunk.message;

            if (msg.content) {
                fullContent += msg.content;
                onEvent({ type: "token", content: msg.content });
            }

            // Tool calls only appear on the final chunk
            if (msg.tool_calls && msg.tool_calls.length > 0) {
                toolCalls = msg.tool_calls;
            }
        }

        // Push the full assistant message into history
        const assistantMessage: Message = {
            role: "assistant",
            content: fullContent,
            tool_calls: toolCalls,
        };
        history.push(assistantMessage);
        messages.push(assistantMessage);

        // If no tool calls were requested, the model is done
        if (!toolCalls || toolCalls.length === 0) {
            break;
        }

        // Execute each tool call and push results back into history
        for (const call of toolCalls) {
            const { name, arguments: args } = call.function;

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
            } catch (err) {
                resultContent = JSON.stringify({
                    error: err instanceof Error ? err.message : String(err),
                });
            }

            onEvent({ type: "tool_result", content: resultContent });

            const toolResultMessage: Message = {
                role: "tool",
                content: resultContent,
            };
            history.push(toolResultMessage);
            messages.push(toolResultMessage);
        }
    }

    onEvent({ type: "done", content: "" });
}
