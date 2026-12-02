"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { lengkapiRincian, type HalamanRincian } from "@/lib/laporan-bertahap";
import { LaporanView } from "./laporan-view";

export function LaporanBertahap({
  awal,
  laporan,
}: {
  awal: HalamanRincian;
  laporan: Omit<ComponentProps<typeof LaporanView>, "rows">;
}) {
  const [data, setData] = useState(awal);
  const [busy, setBusy] = useState(false);
  const [progres, setProgres] = useState(awal.rows.length);
  const [error, setError] = useState("");
  const berjalan = useRef(false);
  const kendali = useRef<AbortController | null>(null);
  useEffect(() => () => kendali.current?.abort(), []);
  const router = useRouter();
  const lengkap = data.rows.length === data.total;
  const muat = async (semua: boolean) => {
    if (berjalan.current) return;
    berjalan.current = true;
    setBusy(true);
    setError("");
    const controller = new AbortController();
    kendali.current = controller;
    const baca = async (
      offset: number,
      limit: number,
      sidik: string,
    ): Promise<HalamanRincian> => {
      const { data: page, error } = await supabaseBrowser()
        .rpc("laporan_rincian_halaman", {
          p_jenis: laporan.jenis,
          p_outlet: laporan.pilihan === "gudang" ? null : laporan.pilihan,
          p_dari: laporan.dari,
          p_sampai: laporan.sampai,
          p_mode: laporan.sim ? "simulasi" : "asli",
          p_bahan: laporan.bahanId,
          p_offset: offset,
          p_limit: limit,
          p_sidik: sidik,
        })
        .abortSignal(controller.signal);
      if (error || !page)
        throw new Error(error?.message ?? "Rincian belum dapat dimuat.");
      return page as HalamanRincian;
    };
    try {
      if (semua)
        setData(
          await lengkapiRincian(data, baca, setProgres, controller.signal),
        );
      else {
        const page = await baca(data.rows.length, 100, data.sidik);
        if (
          page.sidik !== data.sidik ||
          page.total !== data.total ||
          !page.rows.length
        )
          throw new Error("Data berubah. Muat ulang laporan.");
        const rows = [...data.rows, ...page.rows];
        setData({ ...data, rows });
        setProgres(rows.length);
      }
    } catch (e) {
      if (controller.signal.aborted) return;
      setError(
        e instanceof Error ? e.message : "Periksa koneksi lalu coba lagi.",
      );
    } finally {
      berjalan.current = false;
      setBusy(false);
    }
  };
  return (
    <>
      {!lengkap && (
        <section
          className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 print:hidden"
          aria-busy={busy}
        >
          <p className="font-semibold">
            Rincian dimuat bertahap: {data.rows.length.toLocaleString("id-ID")}{" "}
            dari {data.total.toLocaleString("id-ID")} baris
          </p>
          <p className="mt-1 text-sm text-stone-600">
            Muat lengkap untuk mencari, mengurutkan, melihat total, dan
            mengekspor seluruh data pada outlet serta periode ini.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              disabled={busy || !!error}
              onClick={() => muat(false)}
              className="rounded-xl border bg-white px-3 py-2 text-sm disabled:opacity-40"
            >
              Muat 100 berikutnya
            </button>
            <button
              disabled={busy || !!error}
              onClick={() => muat(true)}
              className="rounded-xl bg-kopi-900 px-3 py-2 text-sm text-white disabled:opacity-40"
            >
              {busy
                ? `Memuat ${progres.toLocaleString("id-ID")} / ${data.total.toLocaleString("id-ID")}…`
                : "Muat lengkap untuk pencarian & ekspor"}
            </button>
          </div>
        </section>
      )}
      {error && (
        <p
          role="alert"
          className="mb-4 rounded-xl bg-red-50 p-4 text-sm text-red-800"
        >
          {error}{" "}
          <button onClick={() => router.refresh()} className="ml-2 underline">
            Muat ulang laporan
          </button>
        </p>
      )}
      <LaporanView {...laporan} rows={data.rows} belumLengkap={!lengkap} />
    </>
  );
}
