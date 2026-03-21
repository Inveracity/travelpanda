# Copilot Instructions

## Tech stack

- TypeScript
- Bun
- Hono
- Puppeteer CDP
- Ollama (qwen3.5:9b)
- Headless Chrome
- Lightpanda (currently put on hold due to lack of support)

## Tools

run the server

```sh
bun run index.ts
```

run tests

```sh
bun run test 2>&1
```

lint

```sh
bun run biome check --max-diagnostics=100 2>&1
```

## Always

- Always run tests when changing code
- Always run the linter when changing code
- Always write tests for new features and bug fixes

## Consider

- Consider updating the copilot-instructions.md file when particular code styles are discovered and must be adhered to

## Never

- Never ignore linter warnings without a good reason
- Never ignore test failures without a good reason
