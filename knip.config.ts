import type { KnipConfig } from "knip";

/**
 * Knip configuration.
 * @see https://knip.dev/overview/configuration
 */
const knipConfig: KnipConfig = {
  project: ["src/**/*.ts", "src/**/*.tsx"],
  ignoreDependencies: [
    // Nitro runtime dependency
    "srvx",
    // Imported as "buffer/", so Node does not pick its built-in instead
    "buffer",
  ],
};

export default knipConfig;
