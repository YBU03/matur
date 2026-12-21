"use client";
import { useEffect, useState } from "react";
import { tanya } from "@/components/dialog-tanya";

/**
 * Pita "Versi baru tersedia". Tidak memakai polling berkala:
 * versi hanya dicek saat tab kembali terlihat/fokus, atau saat disentuh (maks. sekali per 5 menit).
 * Bila panggilan Server Action ditolak karena versi lama, pita berubah mendesak.
 */
const VERSI = process.env.NEXT_PUBLIC_VERSI ?? "";
const JEDA = 5 * 60_000;

export function halamanKasir(path: string) {
  return path.startsWith("/kasir") || path.startsWith("/pos") || path.startsWith("/dashboard-pos");
}

export function VersiBaru() {
  const [status, setStatus] = useState<"" | "baru" | "usang">("");

  useEffect(() => {
    if (!VERSI) return;
    let terakhir = Date.now();
    let mati = false;
    const cek = async (paksa = false) => {
      if (mati || (!paksa && Date.now() - terakhir < JEDA)) return;
      terakhir = Date.now();
      try {
        const r = await fetch("/api/versi", { cache: "no-store" });
        const j = (await r.json()) as { v?: string };
        if (j.v && j.v !== VERSI) setStatus((s) => s || "baru");
      } catch {}
    };
    const terlihat = () => document.visibilityState === "visible" && void cek();
    const sentuh = () => void cek();
    // Tangkap respons "Server Action tidak ditemukan" dari versi lama.
    const asli = window.fetch;
    const bungkus: typeof fetch = async (...a) => {
      const r = await asli(...a);
      if (r.headers.get("x-nextjs-action-not-found") === "1") setStatus("usang");
      return r;
    };
    window.fetch = bungkus;
    document.addEventListener("visibilitychange", terlihat);
    window.addEventListener("focus", sentuh);
    window.addEventListener("pointerdown", sentuh, { passive: true });
    return () => {
      mati = true;
      if (window.fetch === bungkus) window.fetch = asli;
      document.removeEventListener("visibilitychange", terlihat);
      window.removeEventListener("focus", sentuh);
      window.removeEventListener("pointerdown", sentuh);
    };
  }, []);

  if (!status) return null;
  const muat = async () => {
    if (
      halamanKasir(location.pathname) &&
      !(await tanya("Muat ulang aplikasi sekarang? Pastikan transaksi yang sedang berjalan sudah selesai.", {
        ya: "Muat ulang",
        bahaya: false,
      }))
    )
      return;
    location.reload();
  };
  return (
    <div
      role="status"
      className={`fixed inset-x-0 bottom-3 z-[90] mx-auto flex w-fit max-w-[calc(100%-2rem)] items-center gap-3 rounded-full px-4 py-2 text-sm shadow-lg print:hidden ${
        status === "usang" ? "bg-red-600 text-white" : "bg-kopi-900 text-white"
      }`}
    >
      <span>
        {status === "usang"
          ? "Aplikasi baru saja diperbarui — muat ulang halaman agar tombol berfungsi."
          : "Versi baru tersedia."}
      </span>
      <button type="button" onClick={muat} className="rounded-full bg-white px-3 py-1 font-semibold text-kopi-900">
        Muat ulang
      </button>
    </div>
  );
}
