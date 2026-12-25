# PixelForge — Free AI Image Generation API

Professional free AI image generator with built-in API keys **and full MCP support** for AI agents.

**Live:** https://free-ai-image-generator-yoshi507s-projects.vercel.app

## Features

- Unlimited free image generation (Pollinations / Flux)
- **Installable PWA** — add to home screen, offline shell, works like an app
- **Batch generation** (up to 8) and **4 variations** of any result, run
  through a rate-limit-aware queue (max 2 at once, spaced starts,
  retry with backoff on 429/5xx, live progress, cancel)
- **Presets** — built-in style/size/model presets, plus your own custom
  presets saved in the browser
- Size presets (Square / Portrait / Landscape / Wide / Story) and model
  choice (Flux / Turbo / GPT Image)
- Create & manage API keys (browser localStorage)
- Generation history
- Full API docs
- **MCP server** (local stdio + remote Streamable HTTP)
- No accounts, no env vars, no paid services

## Linux ARM / Raspberry Pi

Supported — PixelForge is a web app (architecture-independent in the browser, including on a Raspberry Pi), and self-hosting works on arm64 too (e.g. a Raspberry Pi running 64-bit Raspberry Pi OS) with arm64 Node.js: `npm install`, `npm run build`, `npm start`. No x86-only binary is shipped; `npm install` picks the linux-arm64 builds of Next.js's native dependencies automatically.

## Deploy free on Vercel

1. Import this repo on [vercel.com](https://vercel.com) (GitHub sign-in)
2. Deploy with empty environment variables
3. Live at `*.vercel.app` — this instance runs at https://free-ai-image-generator-yoshi507s-projects.vercel.app

## API

```bash
curl -X POST https://free-ai-image-generator-yoshi507s-projects.vercel.app/api/v1/generate \
  -H "Content-Type: application/json" \
  -d '{"prompt": "a quiet harbour at dawn"}'
```

## MCP for AI Agents 🤖

PixelForge exposes a `generate_image` tool so Cursor, Claude Desktop, Claude Code, and any MCP client can generate images directly.

### 1. Remote MCP (recommended — no install)

Once deployed, point any MCP client at:

```
https://free-ai-image-generator-yoshi507s-projects.vercel.app/api/mcp
```

**Cursor example** (`.cursor/mcp.json` or global config):

```json
{
  "mcpServers": {
    "pixelforge": {
      "url": "https://free-ai-image-generator-yoshi507s-projects.vercel.app/api/mcp"
    }
  }
}
```

For clients that only support stdio, use the proxy:

```json
{
  "mcpServers": {
    "pixelforge": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://free-ai-image-generator-yoshi507s-projects.vercel.app/api/mcp"]
    }
  }
}
```

### 2. Local MCP (stdio)

```bash
cd mcp
npm install
npm start
```

Then in Cursor / Claude Desktop:

```json
{
  "mcpServers": {
    "pixelforge": {
      "command": "npx",
      "args": ["tsx", "server.ts"],
      "cwd": "/absolute/path/to/free-ai-image-generator/mcp"
    }
  }
}
```

### Available tool

| Tool | Description |
|------|-------------|
| `generate_image` | Generate a free AI image from a text prompt. Returns a direct image URL. |

**Parameters:**

- `prompt` (required) — text description
- `style` (optional) — `Documentary` \| `Editorial` \| `Ink` \| `Studio` \| `Noir` \| `Render`
- `width` / `height` (optional, default 1024)
- `model` (optional) — `flux` (recommended) \| `turbo` \| `gptimage`
- `seed` (optional) — for reproducibility

### Example

Agent prompt:

> Generate an image of a quiet harbour at dawn, documentary style

→ calls `generate_image` → returns a ready-to-use image URL.

## Local development

```bash
npm install
npm test        # queue / presets / API validation tests
npm run dev
```

MCP endpoint will be available at `http://localhost:3000/api/mcp`.

For the standalone stdio server:

```bash
cd mcp && npm install && npm start
```
