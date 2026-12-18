import type { NextConfig } from 'next';

const blocksApiUrl = (process.env.BLOCKS_API_URL || 'http://127.0.0.1:4000').replace(/\/$/, '');

const nextConfig: NextConfig = {
  reactStrictMode: true,
  async rewrites() {
    return [
      {
        source: '/cdk-blocks/api/:path*',
        destination: `${blocksApiUrl}/:path*`,
      },
    ];
  },
};

export default nextConfig;
