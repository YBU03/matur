"use client";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { hapusFotoAbsen, lihatFotoAbsen } from "@/lib/foto-absen-actions";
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
  const [selected, setSelected] = useState<string[]>([]);
  const [cari, setCari] = useState("");
  const [preview, setPreview] = useState<{
    path: string;
    nama: string;
    url?: string;
    error?: string;
  } | null>(null);
  const visible = (data?.files ?? []).filter((f) =>
    `${f.nama} ${f.outlet}`
      .toLocaleLowerCase("id-ID")
      .includes(cari.toLocaleLowerCase("id-ID").trim()),
  );
  const chosen = visible.filter((f) => selected.includes(f.path));
  const selectedBytes = chosen.reduce((n, f) => n + f.bytes, 0);
  const all = visible.length > 0 && chosen.length === visible.length;
  const toggle = (path: string) =>
    setSelected((prev) =>
      prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path],
    );
  async function lihat(f: DaftarFoto["files"][number]) {
    setPreview({ path: f.path, nama: f.nama });
    try {
      const r = await lihatFotoAbsen(f.path);
      setPreview((prev) => (prev?.path === f.path ? { ...prev, ...r } : prev));
    } catch {
      setPreview((prev) =>
        prev?.path === f.path
          ? { ...prev, error: "Foto belum dapat dimuat." }
          : prev,
      );
    }
  }
  const hapus = async (pilihan: string[]) => {
    if (!data?.files.length || busy) return;
    const paths = [...new Set(pilihan)].filter((path) =>
      data.files.some((f) => f.path === path),
    );
    if (!paths.length) return;
    const jumlah = paths.length;
    const ukuran = data.files
      .filter((f) => paths.includes(f.path))
      .reduce((n, f) => n + f.bytes, 0);
    setBusy(true);
    setPesan("");
    try {
      if (
        !(await tanya(
          `Hapus permanen ${jumlah} foto terpilih (${(ukuran / 1048576).toLocaleString("id-ID", { maximumFractionDigits: 2 })} MB), periode ${dari} sampai ${sampai}? Foto lain tidak ikut dihapus. File foto tidak dapat dipulihkan. Catatan absensi, jam dan lokasi tetap disimpan.`,
          {
            judul: "Hapus foto terpilih",
            ya: `Hapus ${jumlah} foto`,
            bahaya: true,
          },
        ))
      )
        return;
      const r = await hapusFotoAbsen(paths);
      setPesan(
        r.error ??
          `${r.jumlah} foto berhasil dibersihkan. Catatan absensi tetap utuh.`,
      );
      if (!r.error) setSelected([]);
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
      {preview && <FotoPreview foto={preview} tutup={() => setPreview(null)} />}
      <header>
        <h2 className="text-2xl font-bold">Penyimpanan Foto Absen</h2>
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
                disabled={busy || !chosen.length}
                onClick={() => void hapus(chosen.map((f) => f.path))}
                className="rounded-xl border border-red-300 px-4 py-2 font-semibold text-red-700 disabled:opacity-40"
              >
                {busy ? "Membersihkan…" : `Hapus terpilih (${chosen.length})`}
              </button>
            </div>
            <p className="mt-2 text-xs text-stone-500">
              Menampilkan {data.files.length} foto terlama pada periode
              terpilih. Jika jumlahnya lebih dari 100, lanjutkan setelah proses
              pertama selesai.
            </p>
            <div className="mt-4 flex flex-wrap items-end gap-3 rounded-xl bg-matur-50 p-3">
              <label className="text-sm flex-1 min-w-48">
                Cari pada daftar yang dimuat
                <input
                  disabled={busy}
                  value={cari}
                  onChange={(e) => {
                    setCari(e.target.value);
                    setSelected([]);
                  }}
                  placeholder="Nama karyawan atau outlet…"
                  className="mt-1 block w-full rounded-lg border bg-white p-2"
                />
              </label>
              <p aria-live="polite" className="text-sm">
                <b>{chosen.length} foto dipilih</b> ·{" "}
                {(selectedBytes / 1048576).toLocaleString("id-ID", {
                  maximumFractionDigits: 2,
                })}{" "}
                MB
              </p>
              <button
                disabled={busy || !selected.length}
                onClick={() => setSelected([])}
                className="rounded-lg border bg-white px-3 py-2 text-sm disabled:opacity-40"
              >
                Batalkan pilihan
              </button>
            </div>
            <p className="mt-2 text-xs text-stone-500">
              Centang hanya foto yang ingin dihapus. Pencarian dan pilih semua
              berlaku pada {data.files.length} foto yang dimuat, bukan seluruh
              periode. Mengubah pencarian atau daftar mengosongkan pilihan.
            </p>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[500px] text-sm">
                <thead className="bg-matur-50">
                  <tr>
                    <th className="p-2 text-left">
                      <input
                        type="checkbox"
                        aria-label="Pilih semua foto yang ditampilkan"
                        disabled={busy || !visible.length}
                        checked={all}
                        ref={(el) => {
                          if (el) el.indeterminate = chosen.length > 0 && !all;
                        }}
                        onChange={() =>
                          setSelected(all ? [] : visible.map((f) => f.path))
                        }
                        className="h-5 w-5 accent-orange-500"
                      />
                    </th>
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
                  {visible.map((f) => (
                    <tr
                      className={`border-b ${selected.includes(f.path) ? "bg-orange-50" : ""}`}
                      key={f.path}
                    >
                      <td className="p-2">
                        <input
                          type="checkbox"
                          aria-label={`Pilih foto ${f.nama}, ${waktu(f.created_at)}, ${f.path}`}
                          checked={selected.includes(f.path)}
                          disabled={busy}
                          onChange={() => toggle(f.path)}
                          className="h-5 w-5 accent-orange-500"
                        />
                      </td>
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
                        <div className="flex gap-2">
                          <button
                            disabled={busy}
                            onClick={() => void lihat(f)}
                            className="rounded-lg border px-3 py-1 disabled:opacity-40"
                          >
                            Lihat
                          </button>
                          <button
                            disabled={busy}
                            onClick={() => void hapus([f.path])}
                            className="rounded-lg border border-red-200 px-3 py-1 text-red-700 disabled:opacity-40"
                          >
                            Hapus
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!visible.length && (
                <p className="p-4 text-sm text-stone-500">
                  {data.files.length
                    ? "Tidak ada foto yang cocok pada daftar ini."
                    : "Tidak ada foto pada periode ini."}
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

function FotoPreview({
  foto,
  tutup,
}: {
  foto: { nama: string; url?: string; error?: string };
  tutup: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        tutup();
      }}
      onClose={tutup}
      aria-labelledby="judul-pratinjau-foto"
      className="fixed inset-0 m-auto max-h-[90dvh] w-[min(92vw,48rem)] overflow-auto rounded-2xl border p-4 backdrop:bg-black/50"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="judul-pratinjau-foto" className="font-bold">
          Foto absen · {foto.nama}
        </h2>
        <button
          autoFocus
          onClick={tutup}
          className="rounded-xl border px-4 py-2"
        >
          Tutup
        </button>
      </div>
      {foto.error ? (
        <p role="alert" className="p-4 text-red-700">
          {foto.error}
        </p>
      ) : foto.url ? (
        <Image
          unoptimized
          src={foto.url}
          alt={`Foto absen ${foto.nama}`}
          width={900}
          height={900}
          className="mt-4 max-h-[65dvh] w-full object-contain"
        />
      ) : (
        <p role="status" className="p-4">
          Memuat foto…
        </p>
      )}
    </dialog>
  );
}
