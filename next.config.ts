import type { NextConfig } from "next";

// Penanda versi build: dipakai pita "Versi baru tersedia" (src/components/versi-baru.tsx).
const VERSI = process.env.NEXT_PUBLIC_VERSI || Date.now().toString(36);

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_VERSI: VERSI },
  // foto progres proyek dikirim lewat server action
  experimental: { serverActions: { bodySizeLimit: "6mb" } },
};

export default nextConfig;
