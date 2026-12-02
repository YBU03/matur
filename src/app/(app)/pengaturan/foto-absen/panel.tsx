"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { hapusFotoAbsen } from "@/lib/foto-absen-actions";
import { tanya } from "@/components/dialog-tanya";
export type DaftarFoto = {
  jumlah: number;
  bytes: number;
  files: {
    path: string;
    created_at: string;
    bytes: number;
    nama: string;
    outlet: string;
  }[];
  riwayat: {
    waktu: string;
    status: string;
    jumlah: string;
    otomatis: string;
    nama: string | null;
  }[];
};
const waktu = (s: string) =>
  new Date(s).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" });
export function FotoAbsenPanel({
  dari,
  sampai,
  data,
  error,
}: {
  dari: string;
  sampai: string;
  data: DaftarFoto | null;
  error?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false),
    [pesan, setPesan] = useState("");
  const hapus = async (pilihan?: string[]) => {
    if (!data?.files.length || busy) return;
    const paths = pilihan ?? data.files.map((f) => f.path);
    const jumlah = paths.length;
    if (
      !(await tanya(
        `Hapus permanen ${jumlah} foto dalam daftar ini (${dari} sampai ${sampai})? File foto tidak dapat dipulihkan. Catatan absensi, jam dan lokasi tetap disimpan.`,
        { judul: "Hapus foto absen", ya: `Hapus ${jumlah} foto`, bahaya: true },
      ))
    )
      return;
    setBusy(true);
    setPesan("");
    try {
      const r = await hapusFotoAbsen(paths);
      setPesan(
        r.error ??
          `${r.jumlah} foto berhasil dibersihkan. Catatan absensi tetap utuh.`,
      );
      router.refresh();
    } catch {
      setPesan(
        "Proses belum dapat dipastikan. Muat ulang daftar dan periksa riwayat sebelum mencoba lagi.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header>
        <h1 className="text-2xl font-bold">Penyimpanan Foto Absen</h1>
        <p className="mt-2 text-sm text-stone-600">
          Foto mengikuti masa simpan dan jadwal di atas, termasuk foto lama.
          Catatan absensi, jam, lokasi dan rekap tetap disimpan.
        </p>
      </header>
      <section className="rounded-2xl border border-matur-200 bg-white p-4">
        <h2 className="font-bold">Bersihkan foto lebih awal</h2>
        <p className="mt-1 text-sm text-stone-500">
          Khusus Owner dan Admin Pusat. Semua outlet. Filter berdasarkan tanggal
          unggah; maksimal 100 foto per proses.
        </p>
        <form className="mt-4 flex flex-wrap items-end gap-3">
          <input type="hidden" name="tab" value="foto" />
          <label className="text-sm">
            Dari
            <input
              required
              type="date"
              name="dari"
              defaultValue={dari}
              className="mt-1 block rounded-xl border p-2"
            />
          </label>
          <label className="text-sm">
            Sampai
            <input
              required
              type="date"
              name="sampai"
              defaultValue={sampai}
              className="mt-1 block rounded-xl border p-2"
            />
          </label>
          <button className="rounded-xl border px-4 py-2">Tampilkan</button>
        </form>
      </section>
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">
          {error}
        </p>
      )}
      {pesan && (
        <p role="status" className="rounded-xl bg-amber-50 p-3">
          {pesan}
        </p>
      )}
      {data && (
        <>
          <section className="rounded-2xl border border-matur-100 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p>
                <b>{data.jumlah} foto</b> ·{" "}
                {(data.bytes / 1048576).toLocaleString("id-ID", {
                  maximumFractionDigits: 2,
                })}{" "}
                MB pada periode ini
              </p>
              <button
                disabled={busy || !data.files.length}
                onClick={() => void hapus()}
                className="rounded-xl border border-red-300 px-4 py-2 font-semibold text-red-700 disabled:opacity-40"
              >
                {busy
                  ? "Membersihkan…"
                  : `Hapus ${data.files.length} foto dalam daftar`}
              </button>
            </div>
            <p className="mt-2 text-xs text-stone-500">
              Menampilkan {data.files.length} foto terlama pada periode
              terpilih. Jika jumlahnya lebih dari 100, lanjutkan setelah proses
              pertama selesai.
            </p>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[500px] text-sm">
                <thead className="bg-matur-50">
                  <tr>
                    {[
                      "Tanggal unggah (WIB)",
                      "Karyawan",
                      "Outlet",
                      "Ukuran",
                      "Aksi",
                    ].map((s) => (
                      <th className="p-2 text-left" key={s}>
                        {s}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.files.map((f) => (
                    <tr className="border-b" key={f.path}>
                      <td className="p-2">{waktu(f.created_at)}</td>
                      <td className="p-2">{f.nama}</td>
                      <td className="p-2">{f.outlet}</td>
                      <td className="p-2">
                        {(f.bytes / 1024).toLocaleString("id-ID", {
                          maximumFractionDigits: 1,
                        })}{" "}
                        KB
                      </td>
                      <td className="p-2">
                        <button
                          disabled={busy}
                          onClick={() => void hapus([f.path])}
                          className="rounded-lg border border-red-200 px-3 py-1 text-red-700 disabled:opacity-40"
                        >
                          Hapus
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!data.files.length && (
                <p className="p-4 text-sm text-stone-500">
                  Tidak ada foto pada periode ini.
                </p>
              )}
            </div>
          </section>
          <section className="rounded-2xl border border-matur-100 bg-white p-4">
            <h2 className="font-bold">Riwayat pembersihan</h2>
            <ul className="mt-3 space-y-2 text-sm">
              {data.riwayat.map((r, i) => (
                <li key={i} className="rounded-xl bg-matur-50 p-3">
                  {waktu(r.waktu)} · {r.jumlah} foto · {r.status} ·{" "}
                  {r.otomatis === "true" ? "Otomatis" : (r.nama ?? "Admin")}
                </li>
              ))}
            </ul>
            {!data.riwayat.length && (
              <p className="mt-2 text-sm text-stone-500">
                Belum ada pembersihan. Rincian juga tercatat di Log Aktivitas.
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
