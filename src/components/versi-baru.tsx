"use client";
import { useEffect, useState } from "react";
import { tanya } from "@/components/dialog-tanya";

/**
 * Pemberitahuan pembaruan aplikasi (revisi 22 Des 2026): TIDAK ada pengecekan versi otomatis lagi.
 * Pita hanya muncul bila tombol benar-benar gagal karena halaman dibuka sebelum update
 * (respons "Server Action tidak ditemukan"). Pembaruan lain berlaku sendiri saat halaman dimuat ulang.
 */

export function halamanKasir(path: string) {
  return path.startsWith("/kasir") || path.startsWith("/pos") || path.startsWith("/dashboard-pos");
}

export function VersiBaru() {
  const [status, setStatus] = useState<"" | "usang">("");

  useEffect(() => {
    const asli = window.fetch;
    const bungkus: typeof fetch = async (...a) => {
      const r = await asli(...a);
      if (r.headers.get("x-nextjs-action-not-found") === "1") setStatus("usang");
      return r;
    };
    window.fetch = bungkus;
    return () => {
      if (window.fetch === bungkus) window.fetch = asli;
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
      className="fixed inset-x-0 bottom-3 z-[90] mx-auto flex w-fit max-w-[calc(100%-2rem)] items-center gap-3 rounded-full bg-red-600 px-4 py-2 text-sm text-white shadow-lg print:hidden"
    >
      <span>
        Aplikasi baru saja diperbarui — muat ulang halaman agar tombol berfungsi.
      </span>
      <button type="button" onClick={muat} className="rounded-full bg-white px-3 py-1 font-semibold text-kopi-900">
        Muat ulang
      </button>
    </div>
  );
}
