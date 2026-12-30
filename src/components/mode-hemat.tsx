"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { logoutAction } from "@/lib/actions";
import { aturTidur, batasDiam, bebasKeluar, dengarHemat, jamTenang, SETELAN_HEMAT_AWAL, statusTidur, type SetelanHemat } from "@/lib/mode-hemat";

const KUNCI = "matoer-mode-hemat";
const KUNCI_DRAF = "matoer-draf-keluar";
const KUNCI_INFO = "matoer-keluar-idle";

async function bacaSetelan(): Promise<SetelanHemat> {
  try {
    const simpan = sessionStorage.getItem(KUNCI);
    if (simpan) {
      const x = JSON.parse(simpan) as { t: number; s: SetelanHemat };
      if (Date.now() - x.t < 30 * 60_000) return { ...SETELAN_HEMAT_AWAL, ...x.s };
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

type Draf = { path: string; t: number; isi: { k: string; v: string }[] };
const kunciIsian = (el: Element) => el.getAttribute("id") || el.getAttribute("name") || "";

/** Simpan isian form yang sedang terbuka di perangkat ini (bukan server) sebelum keluar otomatis. */
function simpanDraf() {
  const isi: Draf["isi"] = [];
  document.querySelectorAll("main input, main textarea, main select").forEach((el) => {
    const e = el as HTMLInputElement;
    const k = kunciIsian(e);
    if (!k || e.type === "password" || e.type === "hidden" || e.type === "file" || e.type === "checkbox" || e.type === "radio") return;
    if (e.value) isi.push({ k, v: e.value });
  });
  try {
    if (isi.length) localStorage.setItem(KUNCI_DRAF, JSON.stringify({ path: location.pathname + location.search, t: Date.now(), isi } satisfies Draf));
  } catch {}
}

function pulihkanDraf(d: Draf) {
  for (const { k, v } of d.isi) {
    const el = document.getElementById(k) ?? document.getElementsByName(k)[0];
    if (!el) continue;
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

async function keluar() {
  simpanDraf();
  try {
    sessionStorage.setItem(KUNCI_INFO, "1");
  } catch {}
  try {
    await supabaseBrowser().auth.signOut({ scope: "local" });
  } catch {}
  try {
    await logoutAction(); // hapus cookie sesi & peran aktif di server, lalu ke /login
  } catch {}
  location.replace("/login");
}

/** Layar "💤 Mode hemat" + pendeteksi diam + keluar otomatis halaman admin. Satu timer lokal, tanpa panggilan server. */
export function ModeHemat() {
  const path = usePathname() ?? "/";
  const [tidur, setTidur] = useState(false);
  const [tenang, setTenang] = useState(false);
  const [info, setInfo] = useState(false);
  const [draf, setDraf] = useState<Draf | null>(null);

  useEffect(() => {
    let setelan = SETELAN_HEMAT_AWAL;
    let terakhir = Date.now();
    let mulaiTidur = 0;
    let mati = false;
    void bacaSetelan().then((s) => {
      if (!mati) setelan = s;
    });
    const berhenti = dengarHemat((t) => {
      setTidur(t);
      mulaiTidur = t ? Date.now() : 0;
    });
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
      if (!setelan.aktif) return;
      if (statusTidur()) {
        // Halaman admin: keluar setelah tidur N menit. POS/kasir/antrean/pemantau tidak pernah keluar.
        const n = Number(setelan.keluar_menit) || 0;
        if (n > 0 && mulaiTidur && Date.now() - mulaiTidur >= n * 60_000 && !bebasKeluar(location.pathname)) {
          mulaiTidur = 0;
          void keluar();
        }
        return;
      }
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

  // Pemberitahuan di halaman login & tawaran memulihkan isian setelah login kembali.
  useEffect(() => {
    try {
      if (path === "/login" && sessionStorage.getItem(KUNCI_INFO)) {
        setInfo(true);
        sessionStorage.removeItem(KUNCI_INFO);
      }
      const raw = localStorage.getItem(KUNCI_DRAF);
      if (!raw) return setDraf(null);
      const d = JSON.parse(raw) as Draf;
      if (Date.now() - d.t > 24 * 3600_000) return localStorage.removeItem(KUNCI_DRAF);
      setDraf(d.path.split("?")[0] === path ? d : null);
    } catch {}
  }, [path]);

  const buang = () => {
    try {
      localStorage.removeItem(KUNCI_DRAF);
    } catch {}
    setDraf(null);
  };

  return (
    <>
      {info && (
        <div role="status" className="fixed inset-x-0 top-3 z-[96] mx-auto flex w-fit max-w-[calc(100%-2rem)] items-center gap-3 rounded-full bg-kopi-900 px-4 py-2 text-sm text-white shadow-lg">
          Sesi ditutup karena tidak aktif. Silakan masuk lagi.
          <button type="button" onClick={() => setInfo(false)} className="font-semibold underline">Tutup</button>
        </div>
      )}
      {draf && (
        <div role="status" className="fixed inset-x-0 bottom-16 z-[94] mx-auto flex w-fit max-w-[calc(100%-2rem)] flex-wrap items-center gap-2 rounded-2xl bg-amber-100 px-4 py-2 text-sm text-amber-900 shadow-lg print:hidden">
          Ada isian yang belum tersimpan sebelum sesi ditutup.
          <button type="button" onClick={() => { pulihkanDraf(draf); buang(); }} className="rounded-full bg-amber-600 px-3 py-1 font-semibold text-white">Pulihkan isian</button>
          <button type="button" onClick={buang} className="font-semibold underline">Abaikan</button>
        </div>
      )}
      {tidur && (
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
            {!bebasKeluar(path) && (
              <span className="block text-xs opacity-80">Bila tidak disentuh, sesi admin akan ditutup otomatis demi keamanan.</span>
            )}
            <span className="mt-3 inline-block rounded-full bg-white px-5 py-2 font-semibold text-kopi-900">Ketuk untuk lanjut</span>
          </span>
        </button>
      )}
    </>
  );
}
