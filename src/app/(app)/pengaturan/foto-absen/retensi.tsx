"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { aturRetensiFoto } from "@/lib/foto-absen-actions";
import { tanya } from "@/components/dialog-tanya";
export type Retensi = { hari: number; jadwal: string; versi: number };
export function RetensiFoto({ awal }: { awal: Retensi | null }) {
  const router = useRouter();
  const [hari, setHari] = useState(awal?.hari ?? 30),
    [jadwal, setJadwal] = useState(awal?.jadwal ?? "harian"),
    [busy, setBusy] = useState(false),
    [pesan, setPesan] = useState("");
  async function simpan() {
    if (!awal || busy) return;
    setBusy(true);
    setPesan("");
    try {
      const p = await aturRetensiFoto(hari, jadwal);
      if (p.error || !p.data) {
        setPesan(p.error ?? "Pratinjau gagal");
        return;
      }
      if (p.data.versi !== awal.versi) {
        setPesan("Pengaturan berubah. Muat ulang halaman dahulu.");
        return;
      }
      const cocok = await tanya(
        `Simpan masa simpan ${hari} hari, jadwal ${jadwal === "harian" ? "setiap hari" : "H-7 sampai akhir bulan"}? Saat ini ${p.data.jumlah} foto (${(p.data.bytes / 1048576).toLocaleString("id-ID", { maximumFractionDigits: 2 })} MB) telah melewati batas tersebut dan akan memenuhi syarat pembersihan. Jumlah dapat berubah sebelum jadwal berjalan. Termasuk foto lama. File dihapus permanen tanpa salinan; download dahulu bila diperlukan. Catatan absensi tetap tersimpan.`,
        {
          judul: "Konfirmasi masa simpan foto",
          ya: "Simpan pengaturan",
          bahaya: true,
        },
      );
      if (!cocok) return;
      const r = await aturRetensiFoto(hari, jadwal, awal.versi, true);
      setPesan(
        r.error ??
          "Pengaturan tersimpan. Tidak ada foto dihapus oleh tombol ini.",
      );
      if (!r.error) router.refresh();
    } catch {
      setPesan("Belum dapat dipastikan. Muat ulang dan periksa pengaturan.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="rounded-2xl border border-matur-200 bg-white p-4 space-y-3">
      <h2 className="font-bold">Masa simpan & jadwal pembersihan</h2>
      <p className="text-sm text-stone-600">
        Berlaku untuk seluruh outlet, dihitung sejak foto diunggah. Catatan
        absensi, jam, lokasi dan rekap tetap disimpan.
      </p>
      {!awal ? (
        <p role="alert">Pengaturan belum dapat dimuat. Muat ulang halaman.</p>
      ) : (
        <p className="text-sm">
          Saat ini: <b>{awal.hari} hari</b> ·{" "}
          {awal.jadwal === "harian" ? "Setiap hari" : "H-7 sampai akhir bulan"},
          pukul 03.00 WIB.
        </p>
      )}
      <div className="flex flex-wrap gap-4">
        <label className="text-sm">
          Masa simpan
          <select
            disabled={busy || !awal}
            value={hari}
            onChange={(e) => setHari(Number(e.target.value))}
            className="block rounded-xl border p-2 mt-1"
          >
            <option value={7}>7 hari</option>
            <option value={30}>30 hari</option>
          </select>
        </label>
        <label className="text-sm">
          Jadwal
          <select
            disabled={busy || !awal}
            value={jadwal}
            onChange={(e) => setJadwal(e.target.value)}
            className="block rounded-xl border p-2 mt-1"
          >
            <option value="harian">Setiap hari — ringan</option>
            <option value="akhir_bulan">H-7 sampai akhir bulan</option>
          </select>
        </label>
      </div>
      <p className="text-sm text-stone-500">
        {jadwal === "harian"
          ? "Foto melewati batas simpan dibersihkan pada jadwal berikutnya, maksimal 1.000 foto per hari secara bertahap. Sisa antrean menunggu hari berikutnya."
          : "Foto yang melewati batas simpan menunggu jendela H-7 akhir bulan, sehingga dapat tersimpan lebih lama. Di luar jendela itu pekerja pembersihan tidak dipanggil."}{" "}
        Tidak bergantung pada tab pemantauan. Backup tidak diubah.
      </p>
      <button
        disabled={busy || !awal}
        onClick={() => void simpan()}
        className="rounded-xl bg-matur-500 px-4 py-2 font-semibold text-white disabled:opacity-50"
      >
        {busy ? "Memeriksa…" : "Pratinjau & simpan"}
      </button>
      {pesan && (
        <p role="status" className="text-sm rounded-xl bg-amber-50 p-3">
          {pesan}
        </p>
      )}
    </section>
  );
}
