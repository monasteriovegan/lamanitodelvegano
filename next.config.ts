import type { NextConfig } from "next";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  turbopack: {
    root: projectRoot,
  },
  async redirects() {
    return [{
      source: '/:path*',
      has: [{ type: 'host', value: 'www.lamanitodelvegano.cl' }],
      destination: 'https://lamanitodelvegano.cl/:path*',
      permanent: true,
    }];
  },
};

export default nextConfig;
