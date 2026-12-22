import type { NextConfig } from "next";
import { execSync } from "node:child_process";

// Penanda versi build (dibaca /api/versi). Diambil dari commit agar SAMA di setiap evaluasi config
// (Date.now() berbeda antar proses build → dulu memunculkan pita versi terus-menerus).
function versi() {
  if (process.env.NEXT_PUBLIC_VERSI) return process.env.NEXT_PUBLIC_VERSI;
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "lokal";
  }
}
const VERSI = versi();

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_VERSI: VERSI },
  // foto progres proyek dikirim lewat server action
  experimental: { serverActions: { bodySizeLimit: "6mb" } },
};

export default nextConfig;
