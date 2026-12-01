#!/usr/bin/env node
/**
 * PixelForge local MCP server (stdio)
 * Run with: cd mcp && npm install && npm start
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const STYLE_PRESETS = [
  { label: "Documentary", value: "photorealistic, highly detailed, natural light, 8k" },
  { label: "Editorial", value: "editorial photography, cinematic lighting, film grain" },
  { label: "Ink", value: "ink wash illustration, fine linework, paper texture" },
  { label: "Studio", value: "studio product shot, softbox lighting, clean backdrop" },
  { label: "Noir", value: "black and white noir, high contrast, dramatic shadows" },
  { label: "Render", value: "3d render, octane, physically based materials" },
] as const;

function buildImageUrl(params: {
  prompt: string;
  style?: string;
  width?: number;
  height?: number;
  model?: string;
  seed?: number;
}) {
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
      "Returns a direct image URL. No API key or account required.",
    inputSchema: {
      prompt: z.string().min(2).max(1500).describe("The text description of the image to generate"),
      style: z
        .enum(["Documentary", "Editorial", "Ink", "Studio", "Noir", "Render", ""])
        .optional()
        .default("")
        .describe("Optional style preset"),
      width: z.number().int().min(256).max(2048).optional().default(1024),
      height: z.number().int().min(256).max(2048).optional().default(1024),
      model: z.enum(["flux", "turbo", "gptimage"]).optional().default("flux"),
      seed: z.number().int().optional(),
    },
  },
  async (args: {
    prompt: string;
    style?: string;
    width?: number;
    height?: number;
    model?: string;
    seed?: number;
  }) => {
    const { prompt, style, width, height, model, seed } = args;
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
            type: "text" as const,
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
            type: "text" as const,
            text: `Image generated successfully.\n\n**URL:** ${result.url}\n\n**Prompt used:** ${result.fullPrompt}`,
          },
        ],
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      return {
        isError: true,
        content: [{ type: "text" as const, text: `Failed to generate image: ${message}` }],
      };
    }
  }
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
