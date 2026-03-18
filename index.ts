import { app } from "./src/server.ts";

const PORT = Number(process.env.PORT ?? 3000);

console.log(`🐼 TravelPanda server running at http://localhost:${PORT}`);

export default {
    port: PORT,
    fetch: app.fetch,
};
