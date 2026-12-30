"use client";
import { statusTidur } from "@/lib/mode-hemat";
import { useEffect, useState } from "react";
import { laporPerangkatPos } from "@/lib/pos-tim-actions";
import {
  bacaAntrean,
  checkoutSedangDikirim,
  tandaiPindahBeku,
  hapusTertunda,
  kirimCheckout,
  migrasiAntreanLama,
  simpanTertunda,
  type Tertunda,
} from "@/lib/pos-offline";

// Shared across mounts in this tab; an in-flight request survives navigation.
let running = false;
export function PosAntrean() {
  const [rows, setRows] = useState<Tertunda[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    let beku = false;
    let lastReport = "";
    let reportedAt = 0;
    const report = async (rows: Tertunda[]) => {
      const ids = rows.map((x) => x.checkout.client_id).sort();
      const key = JSON.stringify([ids, beku]);
      if (key === lastReport && Date.now() - reportedAt < 60_000) return;
      const status = await laporPerangkatPos(ids, beku);
      lastReport = key;
      reportedAt = Date.now();
      if (status.beku) {
        await tandaiPindahBeku();
        beku = true;
        window.dispatchEvent(new Event("matur-pos-beku"));
      }
    };
    const refresh = async () => {
      try {
        const r = await bacaAntrean();
        if (live) setRows(r);
      } catch (e) {
        if (live) setError((e as Error).message);
      }
    };
    let followup = false;
    const sync = async () => {
      if (!live || running || !navigator.onLine) return;
      running = true;
      if (live) setBusy(true);
      try {
        await migrasiAntreanLama();
        const awal = await bacaAntrean();
        // Device telemetry must never prevent a durable transaction retry.
        const telemetry = report(awal).catch(() => {});
        for (const t of awal) {
          if (
            !t.checkout.izin_id ||
            checkoutSedangDikirim(t.checkout.client_id)
          )
            continue;
          try {
            const r = await kirimCheckout({
              ...t.checkout,
              sinkron_offline: true,
            });
            if (!r.error && r.receipt)
              await hapusTertunda(t.checkout.client_id);
            else
              await simpanTertunda({
                ...t,
                error: r.error ?? "Belum diterima server.",
              });
          } catch {
            break;
          }
        }
        await telemetry;
        const akhir = await bacaAntrean();
        followup = akhir.some(
          (x) =>
            !awal.some((a) => a.checkout.client_id === x.checkout.client_id),
        );
        try {
          await report(akhir);
        } catch {
          /* sales remain independently synced */
        }
        if (live) setError("");
      } catch (e) {
        if (live) setError((e as Error).message);
      } finally {
        running = false;
        if (live) setBusy(false);
        await refresh();
        if (live && followup) {
          followup = false;
          void sync();
        }
      }
    };
    void refresh();
    void sync();
    // Local reads are cheap; idle ticks never call the server before heartbeat is due.
    const i = setInterval(() => {
      void bacaAntrean()
        .then((rows) => {
          // Transaksi tertunda selalu dikirim; detak kosong ditunda saat mode hemat.
          if (rows.length || (!statusTidur() && Date.now() - reportedAt >= 60_000)) void sync();
        })
        .catch(() => {});
    }, 30_000);
    let changeTimer: ReturnType<typeof setTimeout>;
    const change = () => {
      void refresh();
      // IndexedDB writes during sync emit this too. Do not retry failures in a tight loop.
      if (running) return;
      clearTimeout(changeTimer);
      changeTimer = setTimeout(() => void sync(), 300);
    };
    const online = () => void sync();
    const visible = () => {
      if (document.visibilityState === "visible") void sync();
    };
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("matoer-antrean", change);
    window.addEventListener("pos-sync", online);
    return () => {
      live = false;
      clearInterval(i);
      clearTimeout(changeTimer);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("online", online);
      window.removeEventListener("matoer-antrean", change);
      window.removeEventListener("pos-sync", online);
    };
  }, []);
  if (!rows.length && !error) return null;
  return (
    <aside
      className="mx-auto my-3 max-w-6xl rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950"
      role="status"
    >
      <div className="flex justify-between gap-3">
        <b>
          {rows.length} transaksi belum tersinkron{" "}
          {busy ? "· sedang mengirim…" : ""}
        </b>
        <button
          disabled={busy}
          onClick={() => window.dispatchEvent(new Event("pos-sync"))}
          className="font-bold underline"
        >
          Kirim sekarang
        </button>
      </div>
      <button
        className="mt-2 underline"
        onClick={() => {
          const a = document.createElement("a");
          const url = URL.createObjectURL(
            new Blob([JSON.stringify(rows, null, 2)], {
              type: "application/json",
            }),
          );
          a.href = url;
          a.download = `antrean-pos-${new Date().toISOString().slice(0, 10)}.json`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }}
      >
        Unduh salinan antrean untuk pemeriksaan admin
      </button>
      <p className="mt-1">
        Data tersimpan di tablet. Jangan hapus data aplikasi atau keluar akun
        selama antrean belum kosong.
      </p>
      {error && <p className="mt-1 text-red-700">{error}</p>}
      {rows.some((r) => r.error) && (
        <details className="mt-2">
          <summary className="cursor-pointer font-semibold">
            Lihat kendala sinkronisasi
          </summary>
          {rows
            .filter((r) => r.error)
            .map((r) => (
              <p key={r.checkout.client_id} className="mt-1">
                {r.nomorSementara} · {r.waktu} · {r.error}
              </p>
            ))}
        </details>
      )}
    </aside>
  );
}
