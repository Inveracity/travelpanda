# travelpanda

```sh

bun install

# Start both containers
docker compose up -d

# Pull the model into the bound local volume (one-time, ~6 GB)
docker compose exec ollama ollama pull qwen3.5:9b

# Start the app
bun run index.ts
```
