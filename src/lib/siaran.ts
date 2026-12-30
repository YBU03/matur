"use client";

// Pendengar Realtime Broadcast bersama (13 Des 2026).
// Database mengirim pesan kosong "ubah" ke topik privat `t:<tabel>[:outlet|:pengguna|:id:<nilai>]`
// lewat trigger `public.siar_perubahan` — menggantikan postgres_changes yang memakan CPU database.
// Satu kanal per topik dipakai bersama semua komponen (realtime-js menolak kanal ganda dengan topik sama).

import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";

export type PantauTabel = { table: string; filter?: string };

/** Ubah {table, filter} gaya postgres_changes menjadi nama topik siaran. */
export function topikSiaran(p: PantauTabel): string {
  const dasar = `t:${p.table}`;
  const m = p.filter?.match(/^(outlet_id|pengguna_id|id)=eq\.(.+)$/);
  if (!m) return dasar;
  const kunci = m[1] === "outlet_id" ? "outlet" : m[1] === "pengguna_id" ? "pengguna" : "id";
  return `${dasar}:${kunci}:${m[2]}`;
}

type Entri = {
  ch: RealtimeChannel;
  ubah: Set<() => void>;
  status: Set<(terhubung: boolean) => void>;
  terhubung: boolean;
  tutup?: ReturnType<typeof setTimeout>;
};

// Per klien (createBrowserClient mengembalikan klien tunggal di browser).
const semua = new WeakMap<SupabaseClient, Map<string, Entri>>();

/** Dengarkan topik; kembalikan fungsi berhenti. `status` dipanggil saat terhubung/terputus. */
export function dengarSiaran(
  sb: SupabaseClient,
  topik: string,
  ubah: () => void,
  status?: (terhubung: boolean) => void,
): () => void {
  let daftar = semua.get(sb);
  if (!daftar) semua.set(sb, (daftar = new Map()));
  const peta = daftar;
  let e = peta.get(topik);
  if (!e) {
    const baru: Entri = { ch: null as unknown as RealtimeChannel, ubah: new Set(), status: new Set(), terhubung: false };
    baru.ch = sb
      .channel(topik, { config: { private: true } })
      .on("broadcast", { event: "ubah" }, () => baru.ubah.forEach((f) => f()))
      .subscribe((s) => {
        baru.terhubung = s === "SUBSCRIBED";
        baru.status.forEach((f) => f(baru.terhubung));
      });
    peta.set(topik, baru);
    e = baru;
  }
  const entri = e;
  clearTimeout(entri.tutup);
  entri.tutup = undefined;
  entri.ubah.add(ubah);
  if (status) {
    entri.status.add(status);
    if (entri.terhubung) status(true);
  }
  return () => {
    entri.ubah.delete(ubah);
    if (status) entri.status.delete(status);
    if (entri.ubah.size > 0 || peta.get(topik) !== entri) return;
    // Tunda penutupan: pindah halaman sering langsung memasang pendengar topik yang sama lagi,
    // dan realtime-js mengembalikan kanal lama selama penutupan belum selesai.
    clearTimeout(entri.tutup);
    entri.tutup = setTimeout(() => {
      if (entri.ubah.size > 0 || peta.get(topik) !== entri) return;
      peta.delete(topik);
      void sb.removeChannel(entri.ch);
    }, 10_000);
  };
}
