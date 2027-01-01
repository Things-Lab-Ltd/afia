// Reading a product photo (item 43). Uses Claude when ANTHROPIC_API_KEY is set. In development
// without a key a test provider answers, so the flow can be tried; in production without a key the
// feature is off (the app hides the button). Same pattern as payments and ID checks.

const MODEL = process.env.AFIA_AI_MODEL || "claude-opus-5-5";

// What we want back. Prices are left to the seller: they vary by market and day.
const SCHEMA = {
  type: "object",
  properties: {
    isProduct: { type: "boolean", description: "false if the photo doesn't show something a shop would sell" },
    name: { type: "string", description: "Short product name as a Nigerian trader would list it, e.g. 'Indomie Chicken 70g (carton of 40)'" },
    description: { type: "string", description: "One or two plain sentences for buyers. No prices, no made-up claims." },
    brand: { type: "string", description: "Brand if visible, else empty" },
    categorySlug: { type: "string", description: "The best slug from the given list, or empty if none fits" },
    variantHints: { type: "array", items: { type: "string" }, description: "Sizes, colours or pack sizes visible on the product, up to 6" },
  },
  required: ["isProduct", "name", "description", "brand", "categorySlug", "variantHints"],
  additionalProperties: false,
};

const SYSTEM =
  "You help market traders in Nigeria list products in their online shop from a photo. " +
  "Describe only what you can see. If text on the package is readable, use it for the name, brand and size. " +
  "Never guess a price. Keep names under 80 characters and descriptions under 300.";

let client = null;
const claude = {
  name: "claude",
  async readProduct({ jpegBase64, categories }) {
    // Loaded when first used, so starting the server stays quick.
    const Anthropic = require("@anthropic-ai/sdk");
    client ??= new Anthropic({ timeout: 45_000, maxRetries: 1 });
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 2000,
      // A short, well-defined reading job: low effort keeps it quick.
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      // If the model declines, Anthropic's recommended fallback model answers instead.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpegBase64 } },
            { type: "text", text: `Categories (slug: name):\n${categories.map((c) => `${c.slug}: ${c.name}`).join("\n")}\n\nList this product.` },
          ],
        },
      ],
    });
    if (response.stop_reason === "refusal") return null;
    const text = response.content.find((b) => b.type === "text")?.text;
    return text ? JSON.parse(text) : null;
  },
};

// Development only: a fixed, obviously fake answer.
const test = {
  name: "test",
  async readProduct({ categories }) {
    return {
      isProduct: true,
      name: "Test product from photo",
      description: "Filled in by the test AI provider. Set ANTHROPIC_API_KEY to read real photos.",
      brand: "",
      categorySlug: categories[0]?.slug ?? "",
      variantHints: [],
    };
  },
};

const provider = () => {
  if (process.env.ANTHROPIC_API_KEY) return claude;
  if (process.env.NODE_ENV !== "production") return test;
  return null;
};

module.exports = { provider, SCHEMA };
