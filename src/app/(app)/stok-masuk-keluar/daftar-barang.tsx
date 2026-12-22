"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Kartu, isian, tombolAksi } from "@/components/ui-halaman";
import { tanya } from "@/components/dialog-tanya";
import { aksiDaftarBarang } from "@/lib/daftar-barang-actions";
import { hapusBarangTitipan, simpanBarangTitipan } from "@/lib/titipan-actions";

export type BarangDaftar = {
  id: string;
  nama: string;
  satuan: string;
  kategori: string;
  kelompok: "bahan_baku" | "kemasan_snack" | "lainnya";
  urutan: number;
  stok_min: number;
  arsip: boolean;
  outlet_ids: string[];
};
export type TitipanDaftar = { id: string; nama: string; satuan: string; kelompok: "dessert" | "snack" | "lain"; harga: number; urutan: number; aktif: boolean };

const KELOMPOK: Record<BarangDaftar["kelompok"], string> = {
  bahan_baku: "Bahan Baku",
  kemasan_snack: "Kemasan Dessert & Snack",
  lainnya: "Di luar daftar PDF",
};
const KATEGORI = ["Kopi & Susu", "Bubuk", "Sirup & Saus", "Buah & Jus", "Kemasan & Cup", "Lainnya"];
const SATUAN = ["gr", "ml", "pcs", "botol", "kg", "liter", "pack"];
const nf = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 3 });

type Form =
  | { jenis: "tambah" | "ubah"; id?: string; nama: string; satuan: string; kelompok: BarangDaftar["kelompok"]; kategori: string; urutan: string; stok_min: string; outlet_ids: string[] }
  | { jenis: "satuan"; b: BarangDaftar; satuan: string; faktor: string }
  | { jenis: "titipan"; id?: string; nama: string; satuan: string; kelompok: TitipanDaftar["kelompok"]; harga: string };

export function DaftarBarang({
  barang,
  titipan,
  outlets,
  stokKini,
}: {
  barang: BarangDaftar[];
  titipan: TitipanDaftar[];
  outlets: { id: string; nama: string }[];
  /** stok per outlet: bahan_id → outlet_id → jumlah (untuk pratinjau ubah satuan) */
  stokKini: Record<string, Record<string, number>>;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [pesan, setPesan] = useState<{ ok?: string; error?: string }>({});
  const [form, setForm] = useState<Form | null>(null);
  const [lihatArsip, setLihatArsip] = useState(false);
  const [cari, setCari] = useState("");

  const tampil = useMemo(() => {
    const q = cari.trim().toLowerCase();
    return barang
      .filter((b) => b.arsip === lihatArsip && (!q || b.nama.toLowerCase().includes(q)))
      .sort((a, b) => a.urutan - b.urutan || a.nama.localeCompare(b.nama));
  }, [barang, lihatArsip, cari]);
  const grup = (["bahan_baku", "kemasan_snack", "lainnya"] as const).map((k) => [k, tampil.filter((b) => b.kelompok === k)] as const);
  const kurang = barang.filter((b) => !b.arsip && outlets.some((o) => !b.outlet_ids.includes(o.id)));

  const jalan = (f: () => Promise<{ ok?: string; error?: string }>, tutup = true) =>
    start(async () => {
      setPesan({});
      const r = await f();
      setPesan(r);
      if (!r.error) {
        if (tutup) setForm(null);
        router.refresh();
      }
    });

  const bukaTambah = () =>
    setForm({
      jenis: "tambah",
      nama: "",
      satuan: "pcs",
      kelompok: "bahan_baku",
      kategori: "Lainnya",
      urutan: String(Math.max(0, ...barang.filter((b) => b.kelompok !== "lainnya").map((b) => b.urutan)) + 1),
      stok_min: "0",
      outlet_ids: outlets.map((o) => o.id),
    });

  const simpan = () => {
    if (!form) return;
    if (form.jenis === "tambah" || form.jenis === "ubah") {
      if (!form.nama.trim()) return setPesan({ error: "Isi nama barang." });
      const dasar = { nama: form.nama.trim(), kelompok: form.kelompok, kategori: form.kategori, urutan: Number(form.urutan) || 99, stok_min: Number(form.stok_min) || 0 };
      if (form.jenis === "tambah") {
        if (!form.outlet_ids.length) return setPesan({ error: "Centang minimal satu outlet." });
        return jalan(() => aksiDaftarBarang({ aksi: "tambah", ...dasar, satuan: form.satuan.trim(), outlet_ids: form.outlet_ids }));
      }
      return jalan(() => aksiDaftarBarang({ aksi: "ubah", id: form.id!, ...dasar }));
    }
    if (form.jenis === "satuan") {
      const f = Number(String(form.faktor).replace(",", "."));
      if (!form.satuan.trim()) return setPesan({ error: "Isi satuan baru." });
      if (!(f > 0)) return setPesan({ error: "Isi angka konversi lebih dari 0." });
      return jalan(() => aksiDaftarBarang({ aksi: "ubah_satuan", id: form.b.id, satuan: form.satuan.trim(), faktor: f }));
    }
    if (form.jenis !== "titipan") return;
    const t = form;
    if (!t.nama.trim()) return setPesan({ error: "Isi nama barang." });
    return jalan(() => simpanBarangTitipan({ id: t.id, nama: t.nama.trim(), satuan: t.satuan, kelompok: t.kelompok, harga: Number(t.harga) || 0 }));
  };

  const hapus = async (b: BarangDaftar) => {
    if (!(await tanya(`Hapus "${b.nama}"? Bila sudah pernah dipakai (resep/stok/riwayat), barang hanya diarsipkan dan riwayatnya tetap aman.`, { ya: "Hapus" }))) return;
    jalan(() => aksiDaftarBarang({ aksi: "hapus", id: b.id }), false);
  };

  return (
    <div className="space-y-4">
      {pesan.error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{pesan.error}</p>}
      {pesan.ok && <p role="status" className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">✓ {pesan.ok}</p>}

      {kurang.length > 0 && !lihatArsip && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <b>⚠️ {kurang.length} barang belum ada di semua outlet.</b> Lihat badge kuning di tabel, lalu klik <b>Tambahkan</b>.
        </div>
      )}

      <Kartu
        judul={lihatArsip ? "🗄 Arsip barang" : "📋 Daftar Barang"}
        keterangan="Urutan mengikuti nomor daftar barang. Barang yang ditambahkan langsung muncul di Masuk–Keluar dan Stock Opname dengan stok awal 0."
        aksi={
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setLihatArsip((v) => !v)} className={tombolAksi.netral}>
              {lihatArsip ? "← Kembali ke daftar" : "🗄 Arsip"}
            </button>
            {!lihatArsip && (
              <button type="button" onClick={bukaTambah} className={tombolAksi.utama}>
                + Tambah barang
              </button>
            )}
          </div>
        }
      >
        <input value={cari} onChange={(e) => setCari(e.target.value)} placeholder="🔎 Cari barang…" className={`${isian} mb-3 w-full`} />
        {grup.map(([k, list]) =>
          !list.length ? null : (
            <div key={k} className="mb-4">
              <h3 className="mb-1 text-sm font-bold text-kopi-900">
                {KELOMPOK[k]} <span className="font-normal text-stone-500">· {list.length}</span>
              </h3>
              {k === "lainnya" && !lihatArsip && (
                <p className="mb-1 text-xs text-stone-500">Tidak ada di PDF tapi masih dipakai resep, jadi stoknya tetap dipantau.</p>
              )}
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead className="bg-matur-50 text-left text-xs text-stone-500">
                    <tr>
                      <th className="px-2 py-1.5">No</th>
                      <th className="px-2 py-1.5">Nama</th>
                      <th className="px-2 py-1.5">Satuan</th>
                      <th className="px-2 py-1.5">Outlet</th>
                      <th className="px-2 py-1.5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((b) => (
                      <tr key={b.id} className="border-t border-stone-100">
                        <td className="px-2 py-1.5 tabular-nums text-stone-500">{b.urutan}</td>
                        <td className="px-2 py-1.5">
                          <span className="font-medium text-kopi-900">{b.nama}</span>
                          <span className="ml-1 text-xs text-stone-400">{b.kategori}</span>
                        </td>
                        <td className="px-2 py-1.5">{b.satuan}</td>
                        <td className="px-2 py-1.5">
                          <div className="flex flex-wrap gap-1">
                            {outlets.map((o) =>
                              b.outlet_ids.includes(o.id) ? (
                                <span key={o.id} className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-800">✓ {o.nama.replace("Ruma Kopi ", "")}</span>
                              ) : b.arsip ? null : (
                                <button
                                  key={o.id}
                                  type="button"
                                  disabled={pending}
                                  onClick={() => jalan(() => aksiDaftarBarang({ aksi: "tambah_outlet", id: b.id, outlet_id: o.id }), false)}
                                  className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-200"
                                  title="Tambahkan barang ini ke outlet (stok awal 0)"
                                >
                                  Belum ada di {o.nama.replace("Ruma Kopi ", "")} · Tambahkan
                                </button>
                              ),
                            )}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-right">
                          {b.arsip ? (
                            <button type="button" disabled={pending} onClick={() => jalan(() => aksiDaftarBarang({ aksi: "pulihkan", id: b.id }), false)} className="text-xs font-semibold text-emerald-700 hover:underline">
                              ↩ Pulihkan
                            </button>
                          ) : (
                            <span className="inline-flex gap-3 text-xs font-semibold">
                              <button
                                type="button"
                                onClick={() =>
                                  setForm({ jenis: "ubah", id: b.id, nama: b.nama, satuan: b.satuan, kelompok: b.kelompok, kategori: b.kategori, urutan: String(b.urutan), stok_min: String(b.stok_min), outlet_ids: b.outlet_ids })
                                }
                                className="text-kopi-800 hover:underline"
                              >
                                ✏️ Edit
                              </button>
                              <button type="button" onClick={() => setForm({ jenis: "satuan", b, satuan: b.satuan, faktor: "1" })} className="text-kopi-800 hover:underline">
                                ⚖️ Satuan
                              </button>
                              <button type="button" onClick={() => hapus(b)} className="text-red-700 hover:underline">
                                🗑 Hapus
                              </button>
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ),
        )}
        {!tampil.length && <p className="text-sm text-stone-500">{lihatArsip ? "Belum ada barang yang diarsipkan." : "Tidak ada barang yang cocok."}</p>}
      </Kartu>

      {!lihatArsip && (
        <Kartu
          judul="🍰 Dessert & Snack (titipan)"
          keterangan="Diambil dari data Titipan (tidak dobel). Hitung fisik/SO titipan ada di menu Titipan."
          aksi={
            <button type="button" onClick={() => setForm({ jenis: "titipan", nama: "", satuan: "pcs", kelompok: "dessert", harga: "0" })} className={tombolAksi.utama}>
              + Tambah dessert/snack
            </button>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead className="bg-matur-50 text-left text-xs text-stone-500">
                <tr>
                  <th className="px-2 py-1.5">No</th>
                  <th className="px-2 py-1.5">Nama</th>
                  <th className="px-2 py-1.5">Satuan</th>
                  <th className="px-2 py-1.5">Kelompok</th>
                  <th className="px-2 py-1.5 text-right">Harga produsen</th>
                  <th className="px-2 py-1.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {[...titipan].sort((a, b) => a.urutan - b.urutan || a.nama.localeCompare(b.nama)).map((t) => (
                  <tr key={t.id} className={`border-t border-stone-100 ${t.aktif ? "" : "opacity-50"}`}>
                    <td className="px-2 py-1.5 tabular-nums text-stone-500">{t.urutan || "–"}</td>
                    <td className="px-2 py-1.5 font-medium text-kopi-900">{t.nama}{!t.aktif && <span className="ml-1 text-xs text-stone-500">(nonaktif)</span>}</td>
                    <td className="px-2 py-1.5">{t.satuan}</td>
                    <td className="px-2 py-1.5 capitalize">{t.kelompok}</td>
                    <td className={`px-2 py-1.5 text-right tabular-nums ${t.harga ? "" : "font-semibold text-amber-700"}`}>{t.harga ? `Rp ${nf.format(t.harga)}` : "Rp0 · isi harga"}</td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-right text-xs font-semibold">
                      <span className="inline-flex gap-3">
                        <button type="button" onClick={() => setForm({ jenis: "titipan", id: t.id, nama: t.nama, satuan: t.satuan, kelompok: t.kelompok, harga: String(t.harga) })} className="text-kopi-800 hover:underline">
                          ✏️ Edit
                        </button>
                        {t.aktif ? (
                          <button
                            type="button"
                            onClick={async () => {
                              if (await tanya(`Hapus "${t.nama}"? Bila sudah ada riwayat titipan, barang hanya dinonaktifkan.`, { ya: "Hapus" })) jalan(() => hapusBarangTitipan(t.id), false);
                            }}
                            className="text-red-700 hover:underline"
                          >
                            🗑 Hapus
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => jalan(() => simpanBarangTitipan({ id: t.id, nama: t.nama, satuan: t.satuan, kelompok: t.kelompok, harga: t.harga, aktif: true }), false)}
                            className="text-emerald-700 hover:underline"
                          >
                            ↩ Aktifkan
                          </button>
                        )}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Kartu>
      )}

      {form && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true">
          <div className="max-h-[90vh] w-full max-w-md space-y-3 overflow-y-auto rounded-2xl bg-white p-4 shadow-xl">
            <h3 className="text-lg font-bold text-kopi-900">
              {form.jenis === "tambah" ? "+ Tambah barang" : form.jenis === "ubah" ? "✏️ Edit barang" : form.jenis === "satuan" ? `⚖️ Ubah satuan · ${form.b.nama}` : form.id ? "✏️ Edit dessert/snack" : "+ Tambah dessert/snack"}
            </h3>

            {(form.jenis === "tambah" || form.jenis === "ubah") && (
              <>
                <Isian label="Nama barang">
                  <input value={form.nama} onChange={(e) => setForm({ ...form, nama: e.target.value })} className={`${isian} w-full`} autoFocus />
                </Isian>
                <div className="grid grid-cols-2 gap-2">
                  {form.jenis === "tambah" ? (
                    <Isian label="Satuan">
                      <input list="daftar-satuan" value={form.satuan} onChange={(e) => setForm({ ...form, satuan: e.target.value })} className={`${isian} w-full`} />
                    </Isian>
                  ) : (
                    <Isian label="Satuan">
                      <p className="py-2 text-sm">{form.satuan} <span className="text-xs text-stone-500">(ubah lewat ⚖️ Satuan)</span></p>
                    </Isian>
                  )}
                  <Isian label="No. urut">
                    <input type="number" value={form.urutan} onChange={(e) => setForm({ ...form, urutan: e.target.value })} className={`${isian} w-full`} />
                  </Isian>
                  <Isian label="Kelompok">
                    <select value={form.kelompok} onChange={(e) => setForm({ ...form, kelompok: e.target.value as BarangDaftar["kelompok"] })} className={`${isian} w-full`}>
                      {Object.entries(KELOMPOK).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </Isian>
                  <Isian label="Kategori">
                    <select value={form.kategori} onChange={(e) => setForm({ ...form, kategori: e.target.value })} className={`${isian} w-full`}>
                      {[...new Set([...KATEGORI, form.kategori])].map((k) => <option key={k}>{k}</option>)}
                    </select>
                  </Isian>
                  <Isian label="Stok minimum">
                    <input type="number" min={0} value={form.stok_min} onChange={(e) => setForm({ ...form, stok_min: e.target.value })} className={`${isian} w-full`} />
                  </Isian>
                </div>
                {form.jenis === "tambah" && (
                  <fieldset className="rounded-xl border border-stone-200 p-2">
                    <legend className="px-1 text-xs text-stone-500">Dipakai di outlet</legend>
                    {outlets.map((o) => (
                      <label key={o.id} className="mr-3 inline-flex items-center gap-1.5 text-sm">
                        <input
                          type="checkbox"
                          checked={form.outlet_ids.includes(o.id)}
                          onChange={(e) => setForm({ ...form, outlet_ids: e.target.checked ? [...form.outlet_ids, o.id] : form.outlet_ids.filter((x) => x !== o.id) })}
                        />
                        {o.nama}
                      </label>
                    ))}
                  </fieldset>
                )}
              </>
            )}

            {form.jenis === "satuan" && (
              <>
                <Isian label="Satuan baru">
                  <input list="daftar-satuan" value={form.satuan} onChange={(e) => setForm({ ...form, satuan: e.target.value })} className={`${isian} w-full`} />
                </Isian>
                <Isian label={`1 ${form.satuan || "satuan baru"} = berapa ${form.b.satuan}?`}>
                  <input inputMode="decimal" value={form.faktor} onChange={(e) => setForm({ ...form, faktor: e.target.value })} className={`${isian} w-full`} />
                </Isian>
                <PratinjauSatuan b={form.b} satuan={form.satuan} faktor={Number(String(form.faktor).replace(",", "."))} outlets={outlets} stok={stokKini[form.b.id] ?? {}} />
              </>
            )}

            {form.jenis === "titipan" && (
              <>
                <Isian label="Nama">
                  <input value={form.nama} onChange={(e) => setForm({ ...form, nama: e.target.value })} className={`${isian} w-full`} autoFocus />
                </Isian>
                <div className="grid grid-cols-2 gap-2">
                  <Isian label="Satuan">
                    <select value={form.satuan} onChange={(e) => setForm({ ...form, satuan: e.target.value })} className={`${isian} w-full`}>
                      {["pcs", "gram"].map((s) => <option key={s}>{s}</option>)}
                    </select>
                  </Isian>
                  <Isian label="Kelompok">
                    <select value={form.kelompok} onChange={(e) => setForm({ ...form, kelompok: e.target.value as TitipanDaftar["kelompok"] })} className={`${isian} w-full`}>
                      <option value="dessert">Dessert</option>
                      <option value="snack">Snack</option>
                      <option value="lain">Lainnya</option>
                    </select>
                  </Isian>
                  <Isian label={`Harga produsen / ${form.satuan}`}>
                    <input type="number" min={0} value={form.harga} onChange={(e) => setForm({ ...form, harga: e.target.value })} className={`${isian} w-full`} />
                  </Isian>
                </div>
              </>
            )}

            <datalist id="daftar-satuan">{SATUAN.map((s) => <option key={s} value={s} />)}</datalist>
            {pesan.error && <p role="alert" className="text-sm text-red-700">{pesan.error}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => { setForm(null); setPesan({}); }} className={tombolAksi.netral}>Batal</button>
              <button type="button" disabled={pending} onClick={simpan} className={tombolAksi.utama}>{pending ? "Menyimpan…" : "Simpan"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Isian({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-xs text-stone-500">
      {label}
      <div className="mt-1">{children}</div>
    </label>
  );
}

function PratinjauSatuan({ b, satuan, faktor, outlets, stok }: { b: BarangDaftar; satuan: string; faktor: number; outlets: { id: string; nama: string }[]; stok: Record<string, number> }) {
  if (!(faktor > 0)) return null;
  if (faktor === 1)
    return <p className="rounded-xl bg-matur-50 p-2 text-xs text-stone-600">Hanya ganti nama satuan ({b.satuan} → {satuan}). Angka stok & resep tidak berubah.</p>;
  return (
    <div className="space-y-1 rounded-xl bg-amber-50 p-2 text-xs text-amber-900">
      <p className="font-semibold">Pratinjau: stok, takaran resep, stok minimum & HPP dikonversi sekali.</p>
      {outlets.map((o) => (
        <p key={o.id}>
          Stok {o.nama.replace("Ruma Kopi ", "")}: {nf.format(stok[o.id] ?? 0)} {b.satuan} → <b>{nf.format((stok[o.id] ?? 0) / faktor)} {satuan}</b>
        </p>
      ))}
      <p>Riwayat sebelum hari ini tetap tercatat dalam satuan lama ({b.satuan}).</p>
    </div>
  );
}
