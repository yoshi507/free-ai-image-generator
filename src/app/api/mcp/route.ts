import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import { buildImageUrl, STYLE_PRESETS } from "@/lib/pollinations";

const handler = createMcpHandler((server) => {
  server.registerTool(
    "generate_image",
    {
      title: "Generate Image",
      description:
        "Generate a free AI image from a text prompt using PixelForge (Pollinations / Flux). " +
        "Returns a direct image URL. No API key or account required. " +
        "Supports optional style presets, dimensions, and model selection. " +
        "Cannot edit existing images. Text rendering is limited.",
      inputSchema: z.object({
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
      }),
    },
    async ({ prompt, style, width, height, model, seed }) => {
      try {
        const styleValue =
          STYLE_PRESETS.find((p) => p.label === style)?.value ??
          (style || undefined);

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
          content: [
            {
              type: "text" as const,
              text: `Failed to generate image: ${message}`,
            },
          ],
        };
      }
    }
  );

  // Expose available styles as a resource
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
});

export { handler as GET, handler as POST, handler as DELETE };
