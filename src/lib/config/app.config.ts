/**
 * Application configuration
 */
const app = {
  // Product id in the omni-api catalog SSOT (`catalog/products.ts` `id`).
  // `bun brand:sync` pulls this product's logo kit into `public/brand`
  productId: "beacon",
  name: "Beacon",
  description:
    "An always-on AI assistant runtime that connects to every channel — voice, Discord, Telegram, Slack, and more. Deploy a single binary and your assistant is everywhere.",
  links: {
    website: "https://beacon.omni.dev",
    console: "https://console.omni.dev",
    account: "https://account.omni.dev",
    discord: "https://discord.gg/omnidotdev",
    docs: "https://docs.omni.dev/products/beacon",
    github: "https://github.com/omnidotdev",
    feedback: "https://backfeed.omni.dev/workspaces/omni/projects/beacon",
    x: "https://x.com/omnidotdev",
    privacy: "https://omni.dev/legal/privacy",
    terms: "https://omni.dev/legal/terms",
  },
};

export default app;
