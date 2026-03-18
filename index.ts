import { app } from "./src/server.ts";

const PORT = Number(process.env.PORT ?? 3000);

console.log(`🐼 TravelPanda server running at http://localhost:${PORT}`);

export default {
    port: PORT,
    // Disable the idle timeout so long-running SSE streams (Ollama inference +
    // scraping) aren't killed by Bun's default 10-second inactivity timer.
    idleTimeout: 0,
    fetch: app.fetch,
};
