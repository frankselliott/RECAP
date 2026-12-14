import type { NextConfig } from "next";

const config: NextConfig = {
  // Workspace packages are TypeScript sources using NodeNext-style ".js" import specifiers.
  transpilePackages: ["@studio/core", "@studio/engine"],
  serverExternalPackages: ["@anthropic-ai/sdk"],
  poweredByHeader: false,
  webpack: (cfg) => {
    cfg.resolve.extensionAlias = { ".js": [".ts", ".tsx", ".js"] };
    return cfg;
  },
};
export default config;
