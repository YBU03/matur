"use client";

// Tabel pergerakan titipan per tanggal (barang × tanggal). Klik sel untuk melihat, menambah, mengedit
// atau menghapus catatan pada tanggal itu, atau menyesuaikan dengan hitungan fisik tanggal tersebut.
// Semua perubahan tetap lewat catatan pergerakan (titipan_masuk) — tidak ada angka yang ditimpa.
import { useMemo, useState } from "react";
import { minta } from "@/components/dialog-tanya";
import { Spinner } from "@/components/memuat";
import { Badge, Kartu, Kosong, isian, tombolAksi } from "@/components/ui-halaman";
import { catatTitipan, hapusTitipan, ubahTitipan } from "@/lib/titipan-actions";
import { daftarTanggal, susunHarian, type DataHarianTitipan, type SelHarian } from "@/lib/titipan-harian";
import { EditCatatan, JENIS, angka, bertanda, hariIni, tglPendek, type Jenis, type RiwayatBarang } from "./titipan-umum";

type Hasil = { error?: string; ok?: string };
type Barang = { id: string; nama: string; kelompok: string; satuan: string; aktif: boolean };
type Tampil = "sisa" | "masuk" | "terjual" | "keluar" | "koreksi";
const TAMPIL: { v: Tampil; label: string }[] = [
  { v: "sisa", label: "Sisa akhir hari" },
  { v: "masuk", label: "Barang masuk" },
  { v: "terjual", label: "Terjual (POS)" },
  { v: "keluar", label: "Retur + rusak" },
  { v: "koreksi", label: "Koreksi / hitung fisik" },
];
const nilaiSel = (s: SelHarian, t: Tampil) => (t === "keluar" ? s.retur + s.rusak : s[t]);

export function TabelHarianTitipan({
  outletId, awal, akhir, barang, harian, riwayat, q, fKelompok, pending, jalankan, setMsg,
}: {
  outletId: string; awal: string; akhir: string; barang: Barang[]; harian: DataHarianTitipan | null; riwayat: RiwayatBarang[];
  q: string; fKelompok: string; pending: boolean;
  jalankan: (fn: () => Promise<Hasil>, sukses?: () => void) => void; setMsg: (m: Hasil | null) => void;
}) {
  const [tampil, setTampil] = useState<Tampil>("sisa");
  const [pilih, setPilih] = useState<{ b: Barang; s: SelHarian } | null>(null);
  const tanggal = useMemo(() => daftarTanggal(awal, akhir, hariIni()), [awal, akhir]);
  const ada = useMemo(() => {
    const ids = new Set<string>(Object.keys(harian?.awal ?? {}));
    for (const h of harian?.hari ?? []) ids.add(h.barang_id);
    return ids;
  }, [harian]);
  const baris = barang.filter((b) => (b.aktif || ada.has(b.id)) && (!fKelompok || b.kelompok === fKelompok) && (!q || b.nama.toLowerCase().includes(q)));
  const sel = useMemo(() => (harian ? susunHarian(harian, barang.map((b) => b.id), tanggal) : new Map<string, SelHarian[]>()), [harian, barang, tanggal]);

  if (!harian)
    return (
      <Kosong ikon="📅" judul="Tabel per tanggal tersedia untuk rentang maksimal 93 hari">
        Pilih periode harian, mingguan, 10 hari, bulanan, atau kustom yang lebih pendek.
      </Kosong>
    );
  if (!tanggal.length) return <Kosong ikon="📅" judul="Periode ini belum dimulai" />;

  return (
    <Kartu
      judul="📅 Pergerakan per tanggal"
      keterangan="Klik angka untuk melihat rincian tanggal itu, menambah/mengedit barang masuk, retur, rusak, koreksi, atau menyesuaikan hitungan fisik pada tanggal tersebut."
      aksi={
        <select value={tampil} onChange={(e) => setTampil(e.target.value as Tampil)} className={isian} aria-label="Angka yang ditampilkan">
          {TAMPIL.map((t) => <option key={t.v} value={t.v}>{t.label}</option>)}
        </select>
      }
    >
      {!baris.length ? (
        <Kosong ikon="🔎" judul="Tidak ada barang yang cocok" />
      ) : (
        <div className="max-h-[70vh] overflow-auto rounded-xl border border-stone-200">
          <table className="min-w-full border-separate border-spacing-0 text-xs">
            <thead>
              <tr>
                <th className="sticky left-0 top-0 z-20 min-w-40 border-b border-r border-stone-200 bg-stone-50 px-2 py-2 text-left">Barang</th>
                <th className="sticky top-0 z-10 border-b border-stone-200 bg-stone-50 px-2 py-2 text-right">Awal</th>
                {tanggal.map((t) => (
                  <th key={t} className="sticky top-0 z-10 whitespace-nowrap border-b border-stone-200 bg-stone-50 px-2 py-2 text-right font-medium">
                    {tglPendek(t)}
                  </th>
                ))}
                <th className="sticky top-0 z-10 border-b border-l border-stone-200 bg-stone-50 px-2 py-2 text-right">{tampil === "sisa" ? "Sisa akhir" : "Total"}</th>
              </tr>
            </thead>
            <tbody>
              {baris.map((b) => {
                const xs = sel.get(b.id) ?? [];
                const total = tampil === "sisa" ? (xs.at(-1)?.sisa ?? 0) : xs.reduce((n, s) => n + nilaiSel(s, tampil), 0);
                return (
                  <tr key={b.id} className="hover:bg-matur-50/40">
                    <td className="sticky left-0 z-10 border-b border-r border-stone-100 bg-white px-2 py-1.5">
                      <b className="text-kopi-900">{b.nama}</b> <span className="text-stone-400">({b.satuan})</span>
                    </td>
                    <td className="border-b border-stone-100 px-2 py-1.5 text-right tabular-nums text-stone-500">{angka(Number(harian.awal[b.id] ?? 0))}</td>
                    {xs.map((s) => {
                      const v = nilaiSel(s, tampil);
                      const gerak = s.masuk || s.retur || s.rusak || s.koreksi || s.terjual;
                      return (
                        <td key={s.tanggal} className="border-b border-stone-100 p-0 text-right">
                          <button
                            type="button"
                            onClick={() => (setMsg(null), setPilih({ b, s }))}
                            title={`${b.nama} ${s.tanggal}: masuk ${angka(s.masuk)}, terjual ${angka(s.terjual)}, retur ${angka(s.retur)}, rusak ${angka(s.rusak)}, koreksi ${angka(s.koreksi)}, sisa ${angka(s.sisa)}`}
                            className={`relative w-full px-2 py-1.5 text-right tabular-nums hover:bg-matur-100 ${
                              tampil === "sisa" && s.sisa < 0 ? "font-bold text-red-600" : !v ? "text-stone-300" : tampil === "sisa" && !gerak ? "text-stone-400" : "font-semibold text-kopi-900"
                            }`}
                          >
                            {v || tampil === "sisa" ? angka(v) : "·"}
                            {s.catatan > 0 && <span className="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-sky-500" aria-hidden />}
                          </button>
                        </td>
                      );
                    })}
                    <td className={`border-b border-l border-stone-100 px-2 py-1.5 text-right font-bold tabular-nums ${tampil === "sisa" && total < 0 ? "text-red-600" : ""}`}>{angka(total)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-[11px] text-stone-500">
        <span className="mr-1 inline-block size-1.5 rounded-full bg-sky-500 align-middle" /> ada catatan manual (masuk/retur/rusak/koreksi). Terjual dihitung otomatis dari POS × isi menu, mengikuti hari operasional.
      </p>
      {pilih && (
        <DialogSel
          outletId={outletId}
          barang={pilih.b}
          sel={pilih.s}
          riwayat={riwayat.filter((r) => r.barang_id === pilih.b.id && r.tanggal === pilih.s.tanggal)}
          pending={pending}
          jalankan={jalankan}
          tutup={() => setPilih(null)}
        />
      )}
    </Kartu>
  );
}

function DialogSel({
  outletId, barang, sel, riwayat, pending, jalankan, tutup,
}: {
  outletId: string; barang: Barang; sel: SelHarian; riwayat: RiwayatBarang[]; pending: boolean;
  jalankan: (fn: () => Promise<Hasil>, sukses?: () => void) => void; tutup: () => void;
}) {
  const [f, setF] = useState({ jenis: "masuk" as Jenis, qty: "", catatan: "" });
  const [fisik, setFisik] = useState("");
  const [edit, setEdit] = useState<RiwayatBarang | null>(null);
  const selisih = fisik !== "" ? Math.round(Number(fisik) - sel.sisa) : 0;
  const tutupSetelah = () => tutup();
  const baris: [string, number, string][] = [
    ["Stok awal hari", sel.awal, ""],
    ["+ Barang masuk", sel.masuk, "text-emerald-700"],
    ["− Terjual (POS)", sel.terjual, "text-kopi-900"],
    ["− Retur ke produsen", sel.retur, "text-amber-700"],
    ["− Rusak", sel.rusak, "text-red-600"],
    ["± Koreksi", sel.koreksi, "text-sky-700"],
  ];
  return (
    <div role="dialog" aria-modal className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={(e) => e.target === e.currentTarget && tutup()}>
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col rounded-t-3xl bg-white shadow-xl sm:rounded-3xl">
        <div className="border-b p-4">
          <h3 className="text-lg font-bold text-kopi-900">{barang.nama}</h3>
          <p className="text-xs text-stone-500">{tglPendek(sel.tanggal)} · {sel.tanggal} · satuan {barang.satuan}</p>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-sm">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-xl bg-stone-50 p-3">
            {baris.map(([l, n, w]) => (
              <div key={l} className="contents">
                <dt className="text-stone-500">{l}</dt>
                <dd className={`text-right tabular-nums ${w}`}>{angka(n)}</dd>
              </div>
            ))}
            <dt className="border-t pt-1 font-semibold">Sisa akhir hari</dt>
            <dd className={`border-t pt-1 text-right font-bold tabular-nums ${sel.sisa < 0 ? "text-red-600" : ""}`}>{angka(sel.sisa)}</dd>
          </dl>

          <section>
            <h4 className="mb-1 font-semibold text-kopi-900">Catatan tanggal ini ({riwayat.length})</h4>
            {!riwayat.length ? (
              <p className="text-xs text-stone-400">Belum ada catatan manual pada tanggal ini.</p>
            ) : (
              <ul className="divide-y divide-stone-100">
                {riwayat.map((r) => {
                  const j = JENIS.find((x) => x.v === (r.jenis ?? "masuk"));
                  return (
                    <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
                      <Badge nada={j?.nada ?? "biru"}>{j?.label ?? r.jenis}</Badge>
                      <b className={`tabular-nums ${r.qty < 0 ? "text-red-600" : "text-emerald-700"}`}>{r.qty > 0 ? "+" : ""}{angka(r.qty)}</b>
                      <span className="min-w-0 flex-1 truncate text-xs text-stone-500">{r.nama_pembuat ?? "-"}{r.catatan ? ` · “${r.catatan}”` : ""}</span>
                      <button disabled={pending} onClick={() => setEdit(r)} className={tombolAksi.edit}>✏️</button>
                      <button
                        disabled={pending}
                        onClick={async () => {
                          const alasan = await minta(`Hapus catatan ${barang.nama} ${r.qty > 0 ? "+" : ""}${angka(r.qty)} (${tglPendek(r.tanggal)})? Sisa & tagihan dihitung ulang.`, { judul: "Hapus catatan titipan", ya: "Hapus", bahaya: true, placeholder: "alasan (opsional)" });
                          if (alasan === null) return;
                          jalankan(() => hapusTitipan(r.id, alasan), tutupSetelah);
                        }}
                        className={tombolAksi.hapus}
                        aria-label="Hapus catatan"
                      >
                        🗑
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="space-y-2 rounded-xl border border-stone-200 p-3">
            <h4 className="font-semibold text-kopi-900">+ Tambah catatan pada {tglPendek(sel.tanggal)}</h4>
            <div className="grid grid-cols-2 gap-2">
              <select value={f.jenis} onChange={(e) => setF({ ...f, jenis: e.target.value as Jenis })} className={isian}>
                {JENIS.map((j) => <option key={j.v} value={j.v}>{j.label}</option>)}
              </select>
              <input value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value.replace(/[^\d-]/g, "") })} inputMode="numeric" placeholder={`jumlah (${barang.satuan})`} className={isian} />
              <input value={f.catatan} onChange={(e) => setF({ ...f, catatan: e.target.value })} placeholder={f.jenis === "masuk" ? "catatan / no. nota (opsional)" : "alasan (wajib)"} className={`${isian} col-span-2`} />
            </div>
            <button
              disabled={pending || !Number(f.qty) || (f.jenis !== "masuk" && f.catatan.trim().length < 3)}
              onClick={() => jalankan(() => catatTitipan(outletId, "", bertanda(f.jenis, f.qty), sel.tanggal, f.catatan, f.jenis, barang.id), tutupSetelah)}
              className={`${tombolAksi.utama} w-full`}
            >
              {pending ? <><Spinner /> Menyimpan…</> : "Simpan catatan"}
            </button>
          </section>

          <section className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/50 p-3">
            <h4 className="font-semibold text-kopi-900">⚖️ Sesuaikan hitungan fisik per {tglPendek(sel.tanggal)}</h4>
            <p className="text-xs text-stone-500">Isi jumlah yang benar-benar ada di akhir tanggal ini. Sistem membuat catatan koreksi pada tanggal ini; sisa hari-hari berikutnya ikut menyesuaikan.</p>
            <div className="flex items-center gap-2">
              <input value={fisik} onChange={(e) => setFisik(e.target.value.replace(/[^\d]/g, ""))} inputMode="numeric" placeholder="hitungan fisik" aria-label="Hitungan fisik" className={`${isian} w-36 text-right`} />
              <span className={`text-xs tabular-nums ${selisih > 0 ? "text-emerald-700" : selisih < 0 ? "text-red-600" : "text-stone-400"}`}>
                sistem {angka(sel.sisa)} → selisih {selisih > 0 ? "+" : ""}{angka(selisih)}
              </span>
            </div>
            <button
              disabled={pending || fisik === "" || !selisih}
              onClick={() =>
                jalankan(
                  () => catatTitipan(outletId, "", selisih, sel.tanggal, `Hitung fisik: sistem ${angka(sel.sisa)} → fisik ${angka(Number(fisik))} ${barang.satuan}`, "koreksi", barang.id),
                  tutupSetelah,
                )
              }
              className={`${tombolAksi.edit} w-full`}
            >
              Sesuaikan ke {fisik || "…"} {barang.satuan}
            </button>
          </section>
        </div>
        <div className="border-t p-3">
          <button onClick={tutup} className="w-full rounded-xl border border-stone-200 py-2.5 text-sm font-semibold">Tutup</button>
        </div>
      </div>
      {edit && (
        <EditCatatan
          data={edit}
          satuan={barang.satuan}
          pending={pending}
          tutup={() => setEdit(null)}
          simpan={(v) => jalankan(() => ubahTitipan(edit.id, bertanda(v.jenis, v.qty), v.tanggal, v.jenis, v.catatan), tutupSetelah)}
        />
      )}
    </div>
  );
}
