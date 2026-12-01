#!/usr/bin/env node
/**
 * PixelForge MCP Server
 * Exposes free unlimited image generation to any MCP-compatible AI agent.
 *
 * Usage:
 *   npx tsx mcp/server.ts
 *   or: npm run mcp
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

// ─── Image generation (same logic as the website) ───────────────────────────

const STYLE_PRESETS = [
  { label: "Documentary", value: "photorealistic, highly detailed, natural light, 8k" },
  { label: "Editorial", value: "editorial photography, cinematic lighting, film grain" },
  { label: "Ink", value: "ink wash illustration, fine linework, paper texture" },
  { label: "Studio", value: "studio product shot, softbox lighting, clean backdrop" },
  { label: "Noir", value: "black and white noir, high contrast, dramatic shadows" },
  { label: "Render", value: "3d render, octane, physically based materials" },
] as const;

type GenerateParams = {
  prompt: string;
  style?: string;
  width?: number;
  height?: number;
  model?: string;
  seed?: number;
};

function buildImageUrl(params: GenerateParams) {
  const fullPrompt = params.style
    ? `${params.prompt.trim()}, ${params.style}`
    : params.prompt.trim();
  const seed = params.seed ?? Math.floor(Math.random() * 1_000_000);
  const width = params.width ?? 1024;
  const height = params.height ?? 1024;
  const model = params.model ?? "flux";
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(
    fullPrompt
  )}?width=${width}&height=${height}&nologo=true&model=${model}&seed=${seed}&enhance=true`;
  return { url, seed, fullPrompt };
}

// ─── MCP Server ─────────────────────────────────────────────────────────────

const server = new McpServer({
  name: "pixelforge",
  version: "1.0.0",
});

server.registerTool(
  "generate_image",
  {
    title: "Generate Image",
    description:
      "Generate a free AI image from a text prompt using PixelForge (Pollinations / Flux). " +
      "Returns a direct image URL. No API key or account required. " +
      "Supports optional style presets, dimensions, and model selection. " +
      "Cannot edit existing images. Text rendering is limited.",
    inputSchema: {
      prompt: z
        .string()
        .min(2)
        .max(1500)
        .describe("The text description of the image to generate"),
      style: z
        .enum([
          "Documentary",
          "Editorial",
          "Ink",
          "Studio",
          "Noir",
          "Render",
          "",
        ])
        .optional()
        .default("")
        .describe("Optional style preset to append to the prompt"),
      width: z
        .number()
        .int()
        .min(256)
        .max(2048)
        .optional()
        .default(1024)
        .describe("Image width in pixels"),
      height: z
        .number()
        .int()
        .min(256)
        .max(2048)
        .optional()
        .default(1024)
        .describe("Image height in pixels"),
      model: z
        .enum(["flux", "turbo", "gptimage"])
        .optional()
        .default("flux")
        .describe("Generation model (flux is recommended)"),
      seed: z
        .number()
        .int()
        .optional()
        .describe("Optional seed for reproducible results"),
    },
  },
  async ({ prompt, style, width, height, model, seed }) => {
    try {
      const styleValue =
        STYLE_PRESETS.find((p) => p.label === style)?.value ?? (style || undefined);

      const result = buildImageUrl({
        prompt,
        style: styleValue,
        width,
        height,
        model,
        seed,
      });

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                success: true,
                image_url: result.url,
                prompt: result.fullPrompt,
                model: model ?? "flux",
                width: width ?? 1024,
                height: height ?? 1024,
                seed: result.seed,
                generated_at: new Date().toISOString(),
              },
              null,
              2
            ),
          },
          {
            type: "text",
            text: `Image generated successfully.\n\n**URL:** ${result.url}\n\n**Prompt used:** ${result.fullPrompt}`,
          },
        ],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: `Failed to generate image: ${message}`,
          },
        ],
      };
    }
  }
);

// Also expose a simple list of available styles as a resource
server.registerResource(
  "styles",
  "pixelforge://styles",
  {
    title: "Available Style Presets",
    description: "List of built-in style presets for generate_image",
    mimeType: "application/json",
  },
  async () => ({
    contents: [
      {
        uri: "pixelforge://styles",
        mimeType: "application/json",
        text: JSON.stringify(STYLE_PRESETS, null, 2),
      },
    ],
  })
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("PixelForge MCP server running on stdio");
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
