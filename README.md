# PixelForge — Free AI Image Generation API

Professional free AI image generator with built-in API keys **and MCP support** for AI agents.

## Features

- Unlimited free image generation (Pollinations / Flux)
- Create & manage API keys (browser localStorage)
- Generation history
- Full API docs
- **MCP server** — connect Cursor, Claude Desktop, Claude Code, or any MCP agent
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

## MCP (for AI Agents) 🤖

PixelForge includes a ready-to-use MCP server so your AI agents can generate images directly.

### Quick start

```bash
cd mcp
npm install
npm start
```

### Connect to Cursor

Add this to your Cursor MCP config (`~/.cursor/mcp.json` or project `.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "pixelforge": {
      "command": "npx",
      "args": ["tsx", "/absolute/path/to/free-ai-image-generator/mcp/server.ts"]
    }
  }
}
```

Or after `npm install` inside the `mcp` folder:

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

### Connect to Claude Desktop

Edit `claude_desktop_config.json`:

**macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`  
**Windows:** `%APPDATA%\\Claude\\claude_desktop_config.json`

```json
{
  "mcpServers": {
    "pixelforge": {
      "command": "npx",
      "args": ["tsx", "/absolute/path/to/free-ai-image-generator/mcp/server.ts"]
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
- `style` (optional) — `Documentary` | `Editorial` | `Ink` | `Studio` | `Noir` | `Render`
- `width` / `height` (optional, default 1024)
- `model` (optional) — `flux` (recommended) | `turbo` | `gptimage`
- `seed` (optional) — for reproducibility

### Example agent call

```
Generate an image of a quiet harbour at dawn, documentary style
```

The agent will call `generate_image` and get back a ready-to-use image URL.

## Local development

```bash
npm install
npm run dev
```

For the MCP server only:

```bash
cd mcp && npm install && npm start
```
