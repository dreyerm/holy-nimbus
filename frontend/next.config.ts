import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  output: "standalone",
  webpack: (config) => {
    config.resolve.alias = {
      ...config.resolve.alias,
      // pdfjs-dist requires the `canvas` package for server-side rendering;
      // stub it out so webpack doesn't fail resolving it in the browser bundle.
      canvas: path.resolve(__dirname, 'canvas-noop.js'),
    };
    return config;
  },
};

export default nextConfig;
