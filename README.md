# PixelForge — Free AI Image Generation API

Professional free AI image generator with built-in API keys **and full MCP support** for AI agents.

## Features

- Unlimited free image generation (Pollinations / Flux)
- Create & manage API keys (browser localStorage)
- Generation history
- Full API docs
- **MCP server** (local stdio + remote Streamable HTTP)
- No accounts, no env vars, no paid services

## Deploy free on Vercel

1. Import this repo on [vercel.com](https://vercel.com) (GitHub sign-in)
2. Deploy with empty environment variables
3. Live at `*.vercel.app`

## API

```bash
curl -X POST https://YOUR-SITE.vercel.app/api/v1/generate \
  -H "Content-Type: application/json" \
  -d '{"prompt": "a quiet harbour at dawn"}'
```

## MCP for AI Agents 🤖

PixelForge exposes a `generate_image` tool so Cursor, Claude Desktop, Claude Code, and any MCP client can generate images directly.

### 1. Remote MCP (recommended — no install)

Once deployed, point any MCP client at:

```
https://YOUR-SITE.vercel.app/api/mcp
```

**Cursor example** (`.cursor/mcp.json` or global config):

```json
{
  "mcpServers": {
    "pixelforge": {
      "url": "https://YOUR-SITE.vercel.app/api/mcp"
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
      "args": ["-y", "mcp-remote", "https://YOUR-SITE.vercel.app/api/mcp"]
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
npm run dev
```

MCP endpoint will be available at `http://localhost:3000/api/mcp`.

For the standalone stdio server:

```bash
cd mcp && npm install && npm start
```
