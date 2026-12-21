"use client";

// Muat ulang data halaman otomatis saat ada perubahan di database (Supabase Realtime Broadcast),
// dengan cadangan pengecekan berkala bila koneksi realtime tidak tersedia.

import { saatBangun, sedangTidur } from "@/lib/mode-hemat";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { dengarSiaran, topikSiaran } from "@/lib/siaran";

export type Pantau = { table: string; filter?: string };

export function LiveRefresh({ pantau, cadanganDetik = 30 }: { pantau: Pantau[]; cadanganDetik?: number }) {
  const router = useRouter();
  const key = JSON.stringify(pantau);
  useEffect(() => {
    const sb = supabaseBrowser();
    let t: ReturnType<typeof setTimeout> | undefined;
    const segarkan = () => {
      // saat mode hemat, perubahan diambil sekali ketika layar bangun
      if (sedangTidur()) return;
      clearTimeout(t);
      t = setTimeout(() => router.refresh(), 400); // gabungkan beberapa perubahan beruntun
    };
    // Realtime Broadcast dari trigger database (lihat src/lib/siaran.ts), bukan postgres_changes.
    const topik = [...new Set((JSON.parse(key) as Pantau[]).map(topikSiaran))];
    const henti = topik.map((tp) => dengarSiaran(sb, tp, segarkan));
    const poll = setInterval(() => !sedangTidur() && router.refresh(), cadanganDetik * 1000);
    const fokus = () => !sedangTidur() && router.refresh();
    const bangun = saatBangun(() => router.refresh());
    document.addEventListener("visibilitychange", fokus);
    return () => {
      clearTimeout(t);
      clearInterval(poll);
      document.removeEventListener("visibilitychange", fokus);
      henti.forEach((f) => f());
      bangun();
    };
  }, [key, cadanganDetik, router]);
  return null;
}
