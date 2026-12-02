import ogImage from "@/assets/og/og.png?url";
import app from "@/lib/config/app.config";
import { BASE_URL as ENV_BASE_URL } from "@/lib/config/env.config";

const BASE_URL = ENV_BASE_URL ?? "https://beacon.omni.dev";

/**
 * Default share image, imported so Vite fingerprints its URL
 * (`/assets/og-<hash>.png`). Link previews cache an image by URL for days, so
 * a changed image must get a new URL, and the hash does that automatically.
 * The unversioned `public/og.png` copy keeps serving links already shared
 */
const DEFAULT_OG_IMAGE = new URL(ogImage, BASE_URL).toString();

interface MetaTagParams {
  title?: string;
  description?: string;
  image?: string;
  url?: string;
}

/**
 * Create meta tags for SEO and social sharing
 */
const createMetaTags = ({
  title: _title,
  description: _description,
  image,
  url: _url,
}: MetaTagParams = {}) => {
  const title = _title
    ? `${_title} | ${app.name}`
    : `${app.name} - AI Voice & Messaging Gateway`;
  const description =
    _description ??
    "Your personal AI companion with voice and messaging. Connect to any AI provider, run locally or in the cloud.";
  const url = _url ?? BASE_URL;
  const ogImage = image ?? DEFAULT_OG_IMAGE;

  const meta = [
    // Basic
    { title },
    { name: "description", content: description },

    // OpenGraph
    { property: "og:type", content: "website" },
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:url", content: url },
    { property: "og:site_name", content: app.name },
    { property: "og:image", content: ogImage },
    { property: "og:image:width", content: "1200" },
    { property: "og:image:height", content: "630" },

    // Twitter
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: title },
    { name: "twitter:description", content: description },
    { name: "twitter:image", content: ogImage },
    { name: "twitter:url", content: url },
    { name: "twitter:site", content: "@omnidotdev" },
    { name: "twitter:creator", content: "@omnidotdev" },
  ];

  const links = [{ rel: "canonical", href: url }];

  return { meta, links };
};

export default createMetaTags;
