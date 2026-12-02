"use client";

import { useCallback, useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { pantauPerubahan } from "@/lib/pemantau-perubahan";

/** Dashboard data refresh only: never mount on POS checkout or editable forms. */
export function DashboardLive({ awal }: { awal: string | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const sedang = useRef(false);
  const ulang = useRef(false);
  const segarkan = useCallback(() => {
    if (sedang.current) {
      ulang.current = true;
      return;
    }
    sedang.current = true;
    startTransition(() => router.refresh());
  }, [router]);
  useEffect(() => {
    if (pending) return;
    sedang.current = false;
    if (
      ulang.current &&
      document.visibilityState === "visible" &&
      navigator.onLine
    ) {
      ulang.current = false;
      segarkan();
    }
  }, [pending, segarkan]);
  useEffect(() => {
    const sb = supabaseBrowser();
    const pantau = pantauPerubahan({
      awal,
      aktif: () => document.visibilityState === "visible" && navigator.onLine,
      baca: async () => {
        const { data, error } = await sb.rpc("sidik_dashboard");
        if (error || typeof data !== "string")
          throw new Error("Sidik belum tersedia");
        return data;
      },
      segarkan,
    });
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const periksa = () => {
      if (debounce) return;
      debounce = setTimeout(() => {
        debounce = undefined;
        if (
          ulang.current &&
          !sedang.current &&
          document.visibilityState === "visible" &&
          navigator.onLine
        ) {
          ulang.current = false;
          segarkan();
        }
        void pantau.periksa();
      }, 400);
    };
    const ch = sb
      .channel(`dashboard-${Math.random().toString(36).slice(2)}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "sinyal_dashboard" },
        periksa,
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") periksa();
      });
    // Recovery reads only a tiny fingerprint, even if Realtime is unavailable.
    const timer = setInterval(periksa, 60_000);
    document.addEventListener("visibilitychange", periksa);
    window.addEventListener("online", periksa);
    periksa();
    return () => {
      clearTimeout(debounce);
      clearInterval(timer);
      pantau.tutup();
      document.removeEventListener("visibilitychange", periksa);
      window.removeEventListener("online", periksa);
      void sb.removeChannel(ch);
    };
    // The baseline belongs to this mounted page. A refresh must not restart the watcher.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);
  return null;
}
