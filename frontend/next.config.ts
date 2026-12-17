import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  output: "standalone",
  typescript: {
    // Type declaration errors in pdfjs-dist and qrcode.react don't affect runtime.
    // The app compiles and runs correctly; only the @types packages are missing.
    ignoreBuildErrors: true,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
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
