"use client";
import { useEffect, useState } from "react";
import { aturTidur, batasDiam, dengarHemat, jamTenang, SETELAN_HEMAT_AWAL, statusTidur, type SetelanHemat } from "@/lib/mode-hemat";

const KUNCI = "matoer-mode-hemat";

async function bacaSetelan(): Promise<SetelanHemat> {
  try {
    const simpan = sessionStorage.getItem(KUNCI);
    if (simpan) {
      const x = JSON.parse(simpan) as { t: number; s: SetelanHemat };
      if (Date.now() - x.t < 30 * 60_000) return x.s;
    }
  } catch {}
  try {
    const r = await fetch("/api/mode-hemat", { cache: "no-store" });
    const s = { ...SETELAN_HEMAT_AWAL, ...((await r.json()) as Partial<SetelanHemat>) };
    try {
      sessionStorage.setItem(KUNCI, JSON.stringify({ t: Date.now(), s }));
    } catch {}
    return s;
  } catch {
    return SETELAN_HEMAT_AWAL;
  }
}

/** Layar "💤 Mode hemat" + pendeteksi diam. Satu timer lokal, tanpa panggilan server. */
export function ModeHemat() {
  const [tidur, setTidur] = useState(false);
  const [tenang, setTenang] = useState(false);

  useEffect(() => {
    let setelan = SETELAN_HEMAT_AWAL;
    let terakhir = Date.now();
    let mati = false;
    void bacaSetelan().then((s) => {
      if (!mati) setelan = s;
    });
    const berhenti = dengarHemat(setTidur);
    const aktif = () => {
      terakhir = Date.now();
      if (statusTidur()) aturTidur(false);
    };
    const terlihat = () => {
      if (document.visibilityState === "visible") aktif();
    };
    const ev = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    ev.forEach((e) => window.addEventListener(e, aktif, { passive: true }));
    document.addEventListener("visibilitychange", terlihat);
    const t = setInterval(() => {
      if (!setelan.aktif || statusTidur()) return;
      if (Date.now() - terakhir >= batasDiam(setelan)) {
        setTenang(jamTenang(setelan));
        aturTidur(true);
      }
    }, 20_000);
    return () => {
      mati = true;
      berhenti();
      clearInterval(t);
      ev.forEach((e) => window.removeEventListener(e, aktif));
      document.removeEventListener("visibilitychange", terlihat);
    };
  }, []);

  if (!tidur) return null;
  return (
    <button
      type="button"
      onClick={() => aturTidur(false)}
      className="fixed inset-0 z-[95] grid place-items-center bg-kopi-900/70 p-6 text-center text-white backdrop-blur-sm print:hidden"
      aria-label="Ketuk untuk melanjutkan"
    >
      <span className="space-y-2">
        <span className="block text-5xl">💤</span>
        <span className="block text-xl font-bold">Mode hemat</span>
        <span className="block text-sm opacity-90">
          {tenang ? "Jam tenang. " : "Layar tidak dipakai beberapa saat. "}Pemeriksaan data dihentikan sementara agar server hemat.
        </span>
        <span className="mt-3 inline-block rounded-full bg-white px-5 py-2 font-semibold text-kopi-900">Ketuk untuk lanjut</span>
      </span>
    </button>
  );
}
