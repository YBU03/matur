"use client";

// Panel pemeriksaan kelengkapan resep: menu yang terjual tetapi tidak mengurangi bahan apa pun,
// menu titipan tanpa barang/harga produsen, harga bahan yang tidak masuk akal, takaran yang mungkin salah ketik,
// bahan tak terpakai, dan resep yang memakai bahan terhapus. Perbaikan langsung lewat tombol Isi resep / Jadikan titipan.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { cekResepMenu, type CekResep } from "@/lib/stok-outlet-actions";
import { daftarProdusenTitipan, jadikanTitipan } from "@/lib/titipan-actions";

const ang = (n: number) => (Number(n) || 0).toLocaleString("id-ID", { maximumFractionDigits: 3 });
const rp = (n: number) => "Rp " + Math.round(Number(n) || 0).toLocaleString("id-ID");

export function PemeriksaanResep({
  outlet,
  awalanResep = "/menu-varian/",
  bolehTitipan = false,
  bukaAwal = false,
}: {
  outlet: string | null;
  /** awalan tautan perbaikan; id menu ditempel di belakang (mis. "/hpp-menu?resep="). */
  awalanResep?: string;
  bolehTitipan?: boolean;
  bukaAwal?: boolean;
}) {
  const [hari, setHari] = useState(30);
  const [data, setData] = useState<CekResep | null>(null);
  const [galat, setGalat] = useState("");
  const [buka, setBuka] = useState(bukaAwal);
  const [titip, setTitip] = useState<{ menu_id: string; nama: string } | null>(null);
  const [muat, setMuat] = useState(0);

  useEffect(() => {
    let batal = false;
    setGalat("");
    cekResepMenu(outlet, hari)
      .then((r) => !batal && (r.error ? setGalat(r.error) : setData(r.data ?? null)))
      .catch(() => !batal && setGalat("Pemeriksaan resep gagal dimuat."));
    return () => {
      batal = true;
    };
  }, [outlet, hari, muat]);

  if (galat) return <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{galat}</p>;
  if (!data) return null;
  const tanpaHarga = data.titipan_tanpa_harga ?? [];
  const hargaJanggal = data.harga_janggal ?? [];
  const jumlah = data.tanpa_resep.length + data.titipan_tanpa_barang.length + data.takaran_janggal.length + data.bahan_terhapus.length + tanpaHarga.length + hargaJanggal.length;
  const porsi = data.tanpa_resep.reduce((n, m) => n + Number(m.terjual), 0) + data.titipan_tanpa_barang.reduce((n, m) => n + Number(m.terjual), 0);
  const hrefResep = (id: string) => awalanResep + id;
  const tombol = "rounded-lg px-2 py-1 text-xs font-semibold";
  return (
    <section className={`rounded-xl border p-3 text-sm ${jumlah ? "border-amber-300 bg-amber-50" : "border-emerald-200 bg-emerald-50"}`}>
      <button type="button" onClick={() => setBuka(!buka)} className="flex w-full items-center justify-between gap-2 text-left" aria-expanded={buka}>
        <span>
          <b>{jumlah ? "⚠️ Pemeriksaan resep" : "✅ Resep lengkap"}</b>{" "}
          {jumlah
            ? [
                data.tanpa_resep.length + data.titipan_tanpa_barang.length ? `${data.tanpa_resep.length + data.titipan_tanpa_barang.length} menu terjual (${ang(porsi)} porsi, ${data.hari} hari) tidak mengurangi bahan` : "",
                tanpaHarga.length ? `${tanpaHarga.length} titipan belum ada harga produsen` : "",
                hargaJanggal.length ? `${hargaJanggal.length} harga bahan janggal` : "",
                data.takaran_janggal.length ? `${data.takaran_janggal.length} takaran janggal` : "",
                data.bahan_terhapus.length ? `${data.bahan_terhapus.length} resep memakai bahan terhapus` : "",
              ].filter(Boolean).join(" · ")
            : `semua menu terjual ${data.hari} hari terakhir sudah mengurangi bahan atau tercatat sebagai titipan.`}
        </span>
        <span className="shrink-0 text-xs underline">{buka ? "Tutup" : "Lihat rincian"}</span>
      </button>
      {buka && (
        <div className="mt-3 space-y-3">
          <label className="flex items-center gap-2 text-xs">
            Penjualan
            <select value={hari} onChange={(e) => setHari(Number(e.target.value))} className="rounded border bg-white px-2 py-1">
              {[7, 30, 90].map((h) => <option key={h} value={h}>{h} hari terakhir</option>)}
            </select>
          </label>
          <Daftar judul="Menu terjual tanpa resep (stok bahan tidak berkurang)" kosong="Tidak ada.">
            {data.tanpa_resep.map((m) => (
              <li key={m.menu_id} className="flex flex-wrap items-center justify-between gap-2">
                <span>{m.nama}{m.induk ? ` (${m.induk})` : ""} · <span className="tabular-nums text-stone-500">{ang(m.terjual)} terjual</span></span>
                <span className="flex gap-1.5">
                  <Link href={hrefResep(m.menu_id)} className={`${tombol} bg-kopi-900 text-white`}>🧾 Isi resep</Link>
                  {bolehTitipan && !m.induk && (
                    <button type="button" onClick={() => setTitip({ menu_id: m.menu_id, nama: m.nama })} className={`${tombol} border border-sky-300 bg-white text-sky-800`}>🧁 Jadikan titipan</button>
                  )}
                </span>
              </li>
            ))}
          </Daftar>
          {data.titipan_tanpa_barang.length > 0 && (
            <Daftar judul="Menu titipan belum terhubung ke barang titipan" kosong="">
              {data.titipan_tanpa_barang.map((m) => (
                <li key={m.menu_id} className="flex justify-between gap-2">
                  <Link href="/titipan" className="underline">{m.nama}</Link>
                  <span className="tabular-nums">{ang(m.terjual)} terjual</span>
                </li>
              ))}
            </Daftar>
          )}
          {tanpaHarga.length > 0 && (
            <Daftar judul="Titipan belum ada harga produsen (HPP dihitung Rp 0)" kosong="">
              {tanpaHarga.map((m) => (
                <li key={m.menu_id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>{m.nama} · <span className="text-stone-500">jual {rp(m.harga_jual)}</span></span>
                  <Link href={hrefResep(m.menu_id)} className={`${tombol} bg-kopi-900 text-white`}>✎ Isi harga produsen</Link>
                </li>
              ))}
            </Daftar>
          )}
          {hargaJanggal.length > 0 && (
            <Daftar judul="Harga bahan janggal (HPP per satuan pakai jauh dari harga kemasan ÷ isi)" kosong="">
              {hargaJanggal.map((b) => (
                <li key={b.bahan_id} className="flex flex-wrap justify-between gap-2">
                  <Link href="/master/bahan" className="underline">{b.nama}</Link>
                  <span className="tabular-nums">
                    tercatat {rp(b.harga_pokok)}/{b.satuan} · acuan ±{rp(b.acuan)}/{b.satuan} (1 {b.satuan_beli} = {ang(b.konversi)} {b.satuan})
                  </span>
                </li>
              ))}
            </Daftar>
          )}
          <Daftar judul="Resep memakai bahan yang sudah dihapus (pengurangan stok tidak masuk ke bahan aktif)" kosong="Tidak ada.">
            {data.bahan_terhapus.map((r, i) => (
              <li key={i} className="flex justify-between gap-2">
                <Link href={hrefResep(r.menu_id)} className="underline">{r.menu}</Link>
                <span>{r.bahan} {ang(r.takaran)} {r.satuan}{r.pengganti ? ` → ganti ke bahan aktif "${r.pengganti}"` : ""}</span>
              </li>
            ))}
          </Daftar>
          <Daftar judul="Takaran mungkin salah ketik (sangat kecil untuk satuannya)" kosong="Tidak ada.">
            {data.takaran_janggal.map((r, i) => (
              <li key={i} className="flex justify-between gap-2">
                <Link href={hrefResep(r.menu_id)} className="underline">{r.menu}</Link>
                <span className="tabular-nums">{r.bahan} {ang(r.takaran)} {r.satuan}</span>
              </li>
            ))}
          </Daftar>
          <Daftar judul="Bahan belum dipakai di resep mana pun" kosong="Tidak ada.">
            {data.bahan_tak_terpakai.map((b) => (
              <li key={b.bahan_id}>{b.nama} <span className="text-stone-500">({b.satuan}{b.kategori ? ` · ${b.kategori}` : ""})</span></li>
            ))}
          </Daftar>
          <p className="text-xs text-stone-600">Perbaikan berlaku untuk transaksi berikutnya; transaksi lama tidak dihitung ulang. Di editor resep, takaran bisa diketik dalam gram, kg, ml, liter, sdm, pcs, atau pack — sistem mengonversi otomatis.</p>
        </div>
      )}
      {titip && <DialogTitipan menu={titip} onTutup={(ok) => (setTitip(null), ok && setMuat((n) => n + 1))} />}
    </section>
  );
}

export function DialogTitipan({ menu, onTutup }: { menu: { menu_id: string; nama: string }; onTutup: (ok: boolean) => void }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [harga, setHarga] = useState("");
  const [satuan, setSatuan] = useState("pcs");
  const [kelompok, setKelompok] = useState<"dessert" | "snack" | "lain">("snack");
  const [produsen, setProdusen] = useState("");
  const [daftar, setDaftar] = useState<{ id: string; nama: string }[]>([]);
  const [err, setErr] = useState("");
  useEffect(() => {
    daftarProdusenTitipan().then(setDaftar).catch(() => setDaftar([]));
  }, []);
  const kirim = () =>
    start(async () => {
      setErr("");
      try {
        const r = await jadikanTitipan(menu.menu_id, Number(harga.replace(/\./g, "").replace(",", ".")), produsen || null, kelompok, satuan);
        if (r.error) setErr(r.error);
        else {
          router.refresh();
          onTutup(true);
        }
      } catch {
        setErr("Belum tersimpan. Periksa koneksi lalu coba lagi.");
      }
    });
  const kotak = "mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm";
  return (
    <div className="fixed inset-0 z-50 grid place-items-end bg-black/40 sm:place-items-center sm:p-4" role="dialog" aria-modal="true" aria-label={"Jadikan titipan " + menu.nama} onClick={() => !busy && onTutup(false)}>
      <div onClick={(e) => e.stopPropagation()} className="w-full space-y-3 rounded-t-3xl bg-white p-5 shadow-xl sm:max-w-md sm:rounded-3xl">
        <h2 className="text-lg font-extrabold text-kopi-900">🧁 Jadikan titipan · {menu.nama}</h2>
        <p className="text-xs text-stone-600">Untuk produk jadi dari produsen (donat, croissant, kue, merchandise). Tidak memakai resep; HPP = harga produsen. Stok dicatat di Titipan Produk (barang masuk, sisa, retur).</p>
        <label className="block text-sm font-semibold">
          Harga produsen per {satuan || "pcs"} (Rp)
          <input autoFocus inputMode="numeric" value={harga} onChange={(e) => setHarga(e.target.value.replace(/[^0-9.,]/g, ""))} placeholder="mis. 9000" className={kotak} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-sm font-semibold">
            Satuan
            <input value={satuan} maxLength={20} onChange={(e) => setSatuan(e.target.value)} list="satuan-titipan" className={kotak} />
            <datalist id="satuan-titipan">{["pcs", "porsi", "box", "slice", "gram"].map((s) => <option key={s} value={s} />)}</datalist>
          </label>
          <label className="block text-sm font-semibold">
            Kelompok
            <select value={kelompok} onChange={(e) => setKelompok(e.target.value as "dessert" | "snack" | "lain")} className={kotak}>
              <option value="snack">Snack</option>
              <option value="dessert">Dessert / roti</option>
              <option value="lain">Lainnya (merchandise)</option>
            </select>
          </label>
        </div>
        <label className="block text-sm font-semibold">
          Produsen (opsional)
          <select value={produsen} onChange={(e) => setProdusen(e.target.value)} className={kotak}>
            <option value="">— belum dipilih —</option>
            {daftar.map((p) => <option key={p.id} value={p.id}>{p.nama}</option>)}
          </select>
        </label>
        {err && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
        <div className="flex gap-2">
          <button type="button" disabled={busy || harga === ""} onClick={kirim} className="flex-1 rounded-xl bg-kopi-900 py-2.5 text-sm font-bold text-white disabled:opacity-50">{busy ? "Menyimpan…" : "Jadikan titipan"}</button>
          <button type="button" disabled={busy} onClick={() => onTutup(false)} className="rounded-xl border border-stone-200 px-4 py-2.5 text-sm font-semibold">Batal</button>
        </div>
      </div>
    </div>
  );
}

function Daftar({ judul, kosong, children }: { judul: string; kosong: string; children: React.ReactNode[] }) {
  return (
    <div>
      <p className="font-semibold">{judul}</p>
      {children.length ? <ul className="mt-1 space-y-1 rounded-lg bg-white p-2">{children}</ul> : <p className="text-xs text-stone-500">{kosong}</p>}
    </div>
  );
}
