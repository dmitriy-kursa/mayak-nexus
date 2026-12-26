import { withPayload } from "@payloadcms/next/withPayload";

/** @type {import('next').NextConfig} */
const NO_STORE = [
  {
    key: "Cache-Control",
    value: "private, no-cache, no-store, max-age=0, must-revalidate",
  },
];

const nextConfig = {
  reactStrictMode: true,
  // v0.6.21: страница админки и кабинета не должна отдаваться из кеша прокси/CDN —
  // иначе после выкладки вкладка получает старую сборку и серверные действия не находятся.
  async headers() {
    return [
      { source: "/admin", headers: NO_STORE },
      { source: "/admin/:path*", headers: NO_STORE },
      { source: "/workspace/:path*", headers: NO_STORE },
      { source: "/review/:path*", headers: NO_STORE },
    ];
  },
};

export default withPayload(nextConfig);
