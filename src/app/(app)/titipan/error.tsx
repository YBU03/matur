"use client";

import { GagalMemuat } from "@/components/memuat";

export default function Gagal({ reset }: { error: Error; reset: () => void }) {
  return <GagalMemuat reset={reset} />;
}
