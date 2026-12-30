"use client";
// Mode Spreadsheet Catatan Harian (Jspreadsheet CE, MIT). Tampilan TAMBAHAN di laptop/tablet; tabel lama tetap ada.
// - Sel dari POS / pengeluaran / kas terkunci (abu-abu). Hanya kolom penjualan yang bisa diubah.
// - Perubahan DITAMPUNG dulu (kuning) → Ctrl+Z/Ctrl+Y bisa membatalkan → "Simpan semua" menyimpan lewat jalur koreksi
//   yang sudah ada (delta + keterangan, angka POS tetap utuh).
// - Rumus ala Excel (=SUM(C1:C5), =IF(..), =C5+D5) dihitung tanpa eval. HASILNYA yang masuk angka resmi; TEKS rumus
//   disimpan terpisah (lembar_bantu_harian) agar terlihat lagi dan bisa dihitung ulang bila sel yang dirujuk berubah.
// - Kolom bantu: kolom bebas untuk catatan/hitungan sendiri, tidak memengaruhi angka resmi maupun laporan.
import "jspreadsheet-ce/dist/jspreadsheet.css";
import "jsuites/dist/jsuites.css";
import { useEffect, useRef, useState } from "react";
import { minta, tanya } from "@/components/dialog-tanya";
import { hitungRumus, keHuruf, rumusDariTetap, rumusKeTetap, type RujukanSel } from "@/lib/rumus-sel";

type Jss = typeof import("jspreadsheet-ce");
type Lembar = ReturnType<Jss> extends (infer W)[] ? W : never;

export type KolomLembar = { key: string; label: string; bisaEdit: boolean; jenis: string; lebar?: number };
export type PerubahanSel = { r: number; c: number; nilai: number; lama: number };
export type LembarBantu = { kolom: { id: string; label: string }[]; isi: Record<string, string>; rumus: Record<string, string>; versi: number };

const fmt = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(v);
  if (v === "" || v === null || v === undefined || !Number.isFinite(n)) return String(v ?? "");
  return n ? (Number.isInteger(n) ? n : Math.round(n * 100) / 100).toLocaleString("id-ID") : "";
};
const kunciSel = (tgl: string, key: string) => `${tgl}|${key}`;
/** geser rujukan relatif (C5 → C6) saat rumus diisi ke bawah, rujukan $C$5 tetap */
const geserRumus = (f: string, dBaris: number) =>
  f.replace(/(\$?)([A-Za-z]{1,2})(\$?)(\d{1,4})(?![A-Za-z(])/g, (m, a: string, h: string, b: string, n: string) => (b ? m : `${a}${h}${Math.max(1, Number(n) + dBaris)}`));
const tanpaDolar = (f: string) => f.replace(/\$/g, "");

export default function LembarSpreadsheet({
  kolom,
  tanggal,
  tanggalIso,
  data,
  tanda,
  total,
  keterangan,
  pending,
  bantu,
  bolehBantu,
  onPilih,
  onBuka,
  onSimpan,
  onSimpanBantu,
}: {
  kolom: KolomLembar[];
  /** label tanggal per baris */
  tanggal: string[];
  /** tanggal ISO per baris (kunci penyimpanan rumus) */
  tanggalIso: string[];
  /** nilai per baris × kolom (angka atau teks keterangan) */
  data: (number | string | null)[][];
  /** "koreksi" | "manual" | "" per sel */
  tanda: string[][];
  total: (number | string)[];
  keterangan: string;
  pending: boolean;
  bantu: LembarBantu | null;
  bolehBantu: boolean;
  onPilih: (r: number, c: number) => void;
  onBuka: (r: number, c: number) => void;
  onSimpan: (xs: PerubahanSel[]) => Promise<boolean>;
  onSimpanBantu: (b: Omit<LembarBantu, "versi">, versi: number) => Promise<{ versi?: number; error?: string }>;
}) {
  const wadah = useRef<HTMLDivElement>(null);
  const lembar = useRef<Lembar | null>(null);
  const asli = useRef(data);
  const [antre, setAntre] = useState<PerubahanSel[]>([]);
  const [blok, setBlok] = useState<{ n: number; jumlah: number; min: number; max: number } | null>(null);
  const [gagal, setGagal] = useState("");
  const [fx, setFx] = useState<{ x: number; y: number; teks: string } | null>(null);
  const [fxEdit, setFxEdit] = useState("");
  const [bantuKotor, setBantuKotor] = useState(false);
  const [beda, setBeda] = useState<{ x: number; y: number; nilai: number }[]>([]);
  const [simpanBantuJalan, setSimpanBantuJalan] = useState(false);
  // draf lembar bantu (kolom bantu + isi + rumus) — sumber kebenaran sisi klien
  const versi = useRef(bantu?.versi ?? 0);
  const [kolomBantu, setKolomBantu] = useState(bantu?.kolom ?? []);
  const isiBantu = useRef<Record<string, string>>({ ...(bantu?.isi ?? {}) });
  const rumusResmi = useRef<Record<string, string>>({ ...(bantu?.rumus ?? {}) }); // bentuk tetap {key@tgl}
  const menghitung = useRef(false);
  // sel resmi berumus yang hasilnya sudah beda saat dibuka: ditahan sampai user menekan "Terapkan hasil rumus"
  const tahan = useRef<Set<string>>(new Set());

  // kunci per huruf kolom: A = tanggal, B.. = kolom resmi, lalu kolom bantu
  const kunciKolom = ["__tgl", ...kolom.map((k) => k.key), ...kolomBantu.map((b) => `bantu:${b.id}`)];
  const cb = useRef({ onPilih, onBuka, kolom, kunciKolom, tanggalIso, kolomBantu });
  cb.current = { onPilih, onBuka, kolom, kunciKolom, tanggalIso, kolomBantu };

  const jenisX = (x: number): { resmi?: KolomLembar; bantu?: { id: string; label: string }; idx: number } => {
    const { kolom: ks, kolomBantu: bs } = cb.current;
    if (x >= 1 && x <= ks.length) return { resmi: ks[x - 1], idx: x - 1 };
    if (x > ks.length && x <= ks.length + bs.length) return { bantu: bs[x - 1 - ks.length], idx: x - 1 - ks.length };
    return { idx: -1 };
  };
  /** teks rumus (huruf) untuk sel x,y, atau null */
  const rumusDi = (x: number, y: number): string | null => {
    const { kunciKolom: kk, tanggalIso: tg } = cb.current;
    const j = jenisX(x);
    const tgl = tg[y];
    if (!tgl) return null;
    const tetap = j.resmi ? rumusResmi.current[kunciSel(tgl, j.resmi.key)] : j.bantu ? isiBantu.current[kunciSel(tgl, j.bantu.id)] : undefined;
    if (!tetap?.startsWith("=")) return null;
    return rumusDariTetap(tetap, kk, tg) ?? tetap;
  };
  const ambilDari = (ws: Lembar) => (r: RujukanSel) => {
    const v = ws.getValueFromCoords(r.kol, r.baris);
    if (v === "" || v === null || v === undefined) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  const matriks = (d: (number | string | null)[][]) =>
    d.map((row, r) => [tanggal[r] ?? "", ...row.map((v) => v ?? ""), ...cb.current.kolomBantu.map((b) => isiBantu.current[kunciSel(tanggalIso[r], b.id)] ?? "")]);

  /** bandingkan isi lembar dengan data asli → daftar perubahan yang belum disimpan */
  const segarkan = () => {
    const ws = lembar.current;
    if (!ws) return;
    const xs: PerubahanSel[] = [];
    cb.current.kolom.forEach((k, c) => {
      if (!k.bisaEdit) return;
      asli.current.forEach((row, r) => {
        const v = Number(ws.getValueFromCoords(c + 1, r));
        const lama = Number(row[c] ?? 0);
        if (Number.isFinite(v) && v !== lama) xs.push({ r, c, nilai: v, lama });
      });
    });
    setAntre(xs);
  };

  /** hitung ulang semua rumus (resmi yang bisa diedit + kolom bantu) sampai stabil; hasil resmi ikut ditampung kuning */
  const hitungUlang = (ws: Lembar, terapkanResmi: boolean) => {
    const { kolom: ks, kolomBantu: bs, tanggalIso: tg } = cb.current;
    const berbeda: { x: number; y: number; nilai: number }[] = [];
    menghitung.current = true;
    try {
      for (let putaran = 0; putaran < 6; putaran++) {
        let berubah = false;
        berbeda.length = 0;
        const sel: { x: number; y: number }[] = [];
        ks.forEach((k, c) => k.bisaEdit && tg.forEach((t, y) => rumusResmi.current[kunciSel(t, k.key)] && sel.push({ x: c + 1, y })));
        bs.forEach((b, i) => tg.forEach((t, y) => isiBantu.current[kunciSel(t, b.id)]?.startsWith("=") && sel.push({ x: ks.length + 1 + i, y })));
        for (const { x, y } of sel) {
          const f = rumusDi(x, y);
          if (!f) continue;
          const h = hitungRumus(f, ambilDari(ws));
          const nilai = "nilai" in h ? h.nilai : `#${h.galat}`;
          const kini = ws.getValueFromCoords(x, y);
          if (String(kini) === String(nilai) || Number(kini) === nilai) continue;
          const resmi = x <= ks.length;
          if (resmi && (!terapkanResmi || typeof nilai !== "number" || tahan.current.has(`${x}:${y}`))) {
            if (typeof nilai === "number") berbeda.push({ x, y, nilai });
            continue;
          }
          ws.setValueFromCoords(x, y, nilai, true);
          berubah = true;
        }
        if (!berubah) break;
      }
    } finally {
      menghitung.current = false;
    }
    setBeda(berbeda);
    return berbeda;
  };

  const tampilkanFx = (x: number, y: number) => {
    const ws = lembar.current;
    if (!ws || x < 1) return setFx(null);
    const f = rumusDi(x, y);
    const teks = f ?? String(ws.getValueFromCoords(x, y) ?? "");
    setFx({ x, y, teks });
    setFxEdit(teks);
  };

  // bangun (ulang) lembar bila susunan kolom atau data server berubah — ditunda selama masih ada perubahan belum disimpan
  const susunan =
    kolom.map((k) => `${k.key}:${k.bisaEdit}:${k.lebar ?? ""}`).join("|") + `#${tanggal.join(",")}#${kolomBantu.map((b) => `${b.id}:${b.label}`).join(",")}`;
  const sidik = JSON.stringify(data) + JSON.stringify(tanda) + JSON.stringify(total);
  const [sidikAktif, setSidikAktif] = useState(sidik);
  useEffect(() => {
    if (!antre.length && !bantuKotor && sidikAktif !== sidik) setSidikAktif(sidik);
  }, [sidik, sidikAktif, antre.length, bantuKotor]);
  useEffect(() => {
    let batal = false;
    const el = wadah.current;
    if (!el) return;
    (async () => {
      const jss = (await import("jspreadsheet-ce")).default as unknown as Jss;
      if (batal || !el) return;
      asli.current = data;
      const bs = cb.current.kolomBantu;
      const totalBantu = bs.map((b) => {
        let n = 0;
        let ada = false;
        for (const t of tanggalIso) {
          const v = isiBantu.current[kunciSel(t, b.id)];
          if (v && !v.startsWith("=") && Number.isFinite(Number(v))) {
            n += Number(v);
            ada = true;
          }
        }
        return ada ? fmt(n) : "";
      });
      const ws = jss(el, {
        worksheets: [
          {
            data: matriks(data),
            columns: [
              { title: "A · Tanggal", type: "text", readOnly: true, width: 90 },
              ...kolom.map((k, i) => ({
                title: `${keHuruf(i + 1)} · ${k.label}`,
                type: (k.jenis === "keterangan" ? "text" : "numeric") as "text" | "numeric",
                readOnly: !k.bisaEdit,
                width: k.lebar ?? (k.jenis === "keterangan" ? 260 : 110),
                align: (k.jenis === "keterangan" ? "left" : "right") as "left" | "right",
                render: (cell: HTMLTableCellElement, value: unknown, x: number, y: number) => {
                  if (k.jenis !== "keterangan") cell.textContent = fmt(value);
                  const lama = asli.current[y]?.[x - 1];
                  const diubah = k.bisaEdit && Number(value) !== Number(lama ?? 0);
                  const t = tanda[y]?.[x - 1];
                  const adaRumus = !!rumusResmi.current[kunciSel(cb.current.tanggalIso[y], k.key)];
                  cell.style.backgroundColor = diubah ? "#fde68a" : t === "koreksi" ? "#fef3c7" : t === "manual" ? "#ede9fe" : k.bisaEdit ? "" : "#f5f5f4";
                  cell.style.fontWeight = diubah ? "700" : "";
                  cell.style.boxShadow = adaRumus ? "inset 3px 0 0 #0284c7" : "";
                  cell.title = adaRumus ? `Rumus: ${rumusDi(x, y) ?? ""}` : "";
                },
              })),
              ...bs.map((b, i) => ({
                title: `${keHuruf(kolom.length + 1 + i)} · 📝 ${b.label}`,
                type: "text" as const,
                readOnly: !bolehBantu,
                width: 120,
                align: "right" as const,
                render: (cell: HTMLTableCellElement, value: unknown, x: number, y: number) => {
                  const n = Number(value);
                  if (value !== "" && Number.isFinite(n)) cell.textContent = fmt(n);
                  const adaRumus = isiBantu.current[kunciSel(cb.current.tanggalIso[y], b.id)]?.startsWith("=");
                  cell.style.backgroundColor = "#f0f9ff";
                  cell.style.color = String(value).startsWith("#") ? "#dc2626" : "";
                  cell.style.boxShadow = adaRumus ? "inset 3px 0 0 #0284c7" : "";
                  cell.title = adaRumus ? `Rumus: ${rumusDi(x, y) ?? ""}` : "";
                },
              })),
            ],
            footers: [["TOTAL", ...total.map((t) => (typeof t === "number" ? fmt(t) : "")), ...totalBantu]],
            freezeColumns: 1,
            tableOverflow: true,
            tableHeight: "70vh",
            tableWidth: "100%",
            columnSorting: false,
            allowInsertRow: false,
            allowInsertColumn: false,
            allowDeleteRow: false,
            allowDeleteColumn: false,
            allowRenameColumn: false,
            allowManualInsertRow: false,
            allowManualInsertColumn: false,
            columnDrag: false,
            rowDrag: false,
            textOverflow: true,
            selectionCopy: true,
            minDimensions: [kolom.length + 1 + bs.length, tanggal.length],
          },
        ],
        contextMenu: () => [],
        parseFormulas: false,
        onbeforechange: (inst, _cell, xx, yy, nilai) => {
          const x = Number(xx);
          const y = Number(yy);
          if (menghitung.current) return nilai;
          const j = jenisX(x);
          const tgl = cb.current.tanggalIso[y];
          const teks = String(nilai ?? "").trim();
          if (j.bantu) {
            if (!tgl) return inst.getValueFromCoords(x, y);
            const k = kunciSel(tgl, j.bantu.id);
            if (teks.startsWith("=")) {
              const tetap = rumusKeTetap(tanpaDolar(teks), cb.current.kunciKolom, cb.current.tanggalIso);
              if (!tetap) {
                setGagal(`Rumus "${teks}" merujuk sel di luar lembar.`);
                return inst.getValueFromCoords(x, y);
              }
              isiBantu.current[k] = tetap;
              const h = hitungRumus(tanpaDolar(teks), ambilDari(inst));
              setBantuKotor(true);
              setGagal("nilai" in h ? "" : `Rumus "${teks}": ${h.galat}`);
              return "nilai" in h ? h.nilai : `#${h.galat}`;
            }
            if (teks) isiBantu.current[k] = teks.slice(0, 200);
            else delete isiBantu.current[k];
            setBantuKotor(true);
            setGagal("");
            return teks.slice(0, 200);
          }
          const k = j.resmi;
          if (!k?.bisaEdit || !tgl) return inst.getValueFromCoords(x, y);
          const h = hitungRumus(tanpaDolar(teks), ambilDari(inst));
          if (!("nilai" in h)) {
            setGagal(`"${teks}" tidak bisa dihitung: ${h.galat}. Contoh: 15.000 · =15000+3500 · =SUM(C1:C5) · =IF(C3>0;C3;0)`);
            return inst.getValueFromCoords(x, y);
          }
          const key = kunciSel(tgl, k.key);
          const punya = !!rumusResmi.current[key];
          if (teks.startsWith("=")) {
            const tetap = rumusKeTetap(tanpaDolar(teks), cb.current.kunciKolom, cb.current.tanggalIso);
            if (tetap) rumusResmi.current[key] = tetap;
            setBantuKotor(true);
          } else if (punya) {
            delete rumusResmi.current[key];
            setBantuKotor(true);
          }
          setGagal("");
          return h.nilai;
        },
        onafterchanges: (inst) => {
          if (menghitung.current) return;
          hitungUlang(inst, true);
          segarkan();
        },
        onundo: () => segarkan(),
        onredo: () => segarkan(),
        oneditionstart: (_inst, td, x, y) => {
          const f = rumusDi(Number(x), Number(y));
          if (!f) return;
          setTimeout(() => {
            const ed = td.querySelector("input,textarea") as HTMLInputElement | null;
            if (ed) ed.value = f;
            else {
              const ce = td.querySelector("[contenteditable]") as HTMLElement | null;
              if (ce) ce.textContent = f;
            }
          }, 0);
        },
        onselection: (inst, x1, y1, x2, y2) => {
          if (x1 >= 1 && x1 <= cb.current.kolom.length) cb.current.onPilih(y1, x1 - 1);
          tampilkanFx(x1, y1);
          let n = 0;
          let jumlah = 0;
          let min = Infinity;
          let max = -Infinity;
          for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++)
            for (let x = Math.max(1, Math.min(x1, x2)); x <= Math.max(x1, x2); x++) {
              const raw = inst.getValueFromCoords(x, y);
              const v = Number(raw);
              if (Number.isFinite(v) && String(raw) !== "") {
                n++;
                jumlah += v;
                min = Math.min(min, v);
                max = Math.max(max, v);
              }
            }
          setBlok(n > 1 ? { n, jumlah, min, max } : null);
        },
      } as Parameters<Jss>[1]);
      lembar.current = ws[0];
      setAntre([]);
      tahan.current = new Set(hitungUlang(ws[0], false).map((v) => `${v.x}:${v.y}`));
    })();
    // sel terkunci: klik dua kali = buka rincian/pengeluaran (seperti tabel lama)
    const dbl = (e: MouseEvent) => {
      const td = (e.target as HTMLElement).closest("td[data-x]") as HTMLElement | null;
      if (!td) return;
      const x = Number(td.dataset.x);
      const y = Number(td.dataset.y);
      const k = cb.current.kolom[x - 1];
      if (k && !k.bisaEdit) cb.current.onBuka(y, x - 1);
    };
    // Ctrl+D = isi ke bawah dari baris teratas blok (rumus ikut bergeser seperti Excel)
    const kunci = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "d") return;
      const ws = lembar.current;
      const s = ws?.getSelection?.();
      if (!ws || !s) return;
      e.preventDefault();
      const [x1, y1, x2, y2] = s;
      const ubah: { x: number; y: number; value: string | number }[] = [];
      for (let x = Math.max(1, Math.min(x1, x2)); x <= Math.max(x1, x2); x++) {
        const atas = Math.min(y1, y2);
        const f = rumusDi(x, atas);
        const v = ws.getValueFromCoords(x, atas);
        for (let y = atas + 1; y <= Math.max(y1, y2); y++) ubah.push({ x, y, value: f ? geserRumus(f, y - atas) : (v as string | number) });
      }
      if (ubah.length) ws.setValue(ubah.map((u) => ({ x: u.x, y: u.y, value: u.value })) as never);
    };
    el.addEventListener("dblclick", dbl);
    el.addEventListener("keydown", kunci, true);
    return () => {
      batal = true;
      el.removeEventListener("dblclick", dbl);
      el.removeEventListener("keydown", kunci, true);
      import("jspreadsheet-ce").then((m) => {
        try {
          (m.default as unknown as Jss).destroy(el as never, true);
        } catch {
          /* sudah dilepas */
        }
      });
      lembar.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [susunan, sidikAktif]);

  const batalkan = () => {
    isiBantu.current = { ...(bantu?.isi ?? {}) };
    rumusResmi.current = { ...(bantu?.rumus ?? {}) };
    setKolomBantu(bantu?.kolom ?? []);
    menghitung.current = true;
    lembar.current?.setData(matriks(asli.current));
    menghitung.current = false;
    if (lembar.current) hitungUlang(lembar.current, false);
    setBantuKotor(false);
    setAntre([]);
  };
  const simpanBantu = async () => {
    setSimpanBantuJalan(true);
    try {
      const r = await onSimpanBantu({ kolom: kolomBantu, isi: isiBantu.current, rumus: rumusResmi.current }, versi.current);
      if (r.error) {
        setGagal(r.error);
        return false;
      }
      versi.current = r.versi ?? versi.current + 1;
      setBantuKotor(false);
      return true;
    } finally {
      setSimpanBantuJalan(false);
    }
  };
  const simpan = async () => {
    setGagal("");
    if (antre.length && !(await onSimpan(antre))) return;
    if (bantuKotor && !(await simpanBantu())) return;
    setAntre([]);
  };
  const terapkanBeda = () => {
    const ws = lembar.current;
    if (!ws || !beda.length) return;
    menghitung.current = true;
    try {
      for (const b of beda) ws.setValueFromCoords(b.x, b.y, b.nilai, true);
    } finally {
      menghitung.current = false;
    }
    tahan.current = new Set();
    setBeda([]);
    segarkan();
  };
  const fxSimpan = () => {
    const ws = lembar.current;
    if (!ws || !fx) return;
    ws.setValueFromCoords(fx.x, fx.y, fxEdit);
    tampilkanFx(fx.x, fx.y);
  };
  const tambahKolom = async () => {
    if (antre.length) return setGagal("Simpan atau batalkan perubahan dulu sebelum menambah kolom bantu.");
    const nama = (await minta("Nama kolom bantu (mis. Catatan kas, Hitungan setoran). Tidak memengaruhi angka resmi/laporan.", { judul: "Tambah kolom bantu", ya: "Tambah", placeholder: "nama kolom" }))?.trim();
    if (!nama) return;
    if (kolomBantu.length >= 8) return setGagal("Kolom bantu maksimal 8.");
    setKolomBantu([...kolomBantu, { id: Math.random().toString(36).slice(2, 8), label: nama.slice(0, 40) }]);
    setBantuKotor(true);
  };
  const hapusKolom = async (id: string) => {
    if (antre.length) return setGagal("Simpan atau batalkan perubahan dulu sebelum menghapus kolom bantu.");
    const b = kolomBantu.find((k) => k.id === id);
    if (!b || !(await tanya(`Hapus kolom bantu "${b.label}" beserta isinya? Angka resmi tidak terpengaruh. Isi lama tetap tercatat di riwayat aktivitas.`, { ya: "Hapus", bahaya: true }))) return;
    for (const k of Object.keys(isiBantu.current)) if (k.endsWith(`|${id}`)) delete isiBantu.current[k];
    setKolomBantu(kolomBantu.filter((k) => k.id !== id));
    setBantuKotor(true);
  };
  const ganti = antre.length + (bantuKotor ? 1 : 0);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-matur-200 bg-white px-3 py-2 text-xs">
        <span className="text-stone-600">
          📊 Mode Spreadsheet · <b>Ctrl+C/Ctrl+V</b> salin-tempel dengan Excel · rumus: <b>=15000+3500</b>, <b>=C5+D5</b>, <b>=SUM(C1:C10)</b>, <b>=ROUND(C5*10%;0)</b>,{" "}
          <b>=IF(C5&gt;0;C5;0)</b> · <b>Ctrl+D</b> isi ke bawah · tarik pojok blok untuk menyalin · <b>Ctrl+Z</b>/<b>Ctrl+Y</b> batal/ulang · klik dua kali sel abu-abu = rincian
        </span>
        <span className="ml-auto flex flex-wrap gap-2">
          <span><i className="inline-block size-2.5 rounded-sm bg-stone-100 align-middle" /> terkunci</span>
          <span><i className="inline-block size-2.5 rounded-sm bg-violet-200 align-middle" /> manual/platform</span>
          <span><i className="inline-block size-2.5 rounded-sm bg-amber-100 align-middle" /> disesuaikan</span>
          <span><i className="inline-block size-2.5 rounded-sm bg-amber-300 align-middle" /> belum disimpan</span>
          <span><i className="inline-block h-2.5 w-1 rounded-sm bg-sky-600 align-middle" /> berumus</span>
          <span><i className="inline-block size-2.5 rounded-sm bg-sky-50 align-middle ring-1 ring-sky-200" /> kolom bantu</span>
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded-md bg-stone-100 px-2 py-1.5 font-mono font-semibold text-stone-600">{fx ? `${keHuruf(fx.x)}${fx.y + 1}` : "—"}</span>
        <span className="font-semibold italic text-stone-500">fx</span>
        <input
          value={fxEdit}
          onChange={(e) => setFxEdit(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), fxSimpan())}
          disabled={!fx}
          placeholder="pilih sel untuk melihat isi/rumusnya"
          aria-label="Baris rumus"
          className="min-w-0 flex-1 rounded-md border border-stone-200 px-2 py-1.5 font-mono"
        />
        {bolehBantu && (
          <>
            {kolomBantu.map((b) => (
              <span key={b.id} className="flex items-center gap-1 rounded-full bg-sky-50 px-2 py-1 text-sky-800 ring-1 ring-sky-200">
                📝 {b.label}
                <button type="button" onClick={() => hapusKolom(b.id)} aria-label={`Hapus kolom bantu ${b.label}`} className="font-bold text-sky-500 hover:text-red-600">×</button>
              </span>
            ))}
            <button type="button" onClick={tambahKolom} className="rounded-lg border border-sky-300 bg-white px-2 py-1.5 font-semibold text-sky-700">
              + Kolom bantu
            </button>
          </>
        )}
      </div>
      <div ref={wadah} className="matoer-lembar overflow-hidden rounded-2xl border border-matur-200 bg-white text-xs" />
      {blok && (
        <p className="text-xs text-stone-600">
          Blok {blok.n} sel · Jumlah <b className="tabular-nums">{fmt(blok.jumlah)}</b> · Rata-rata <b className="tabular-nums">{fmt(blok.jumlah / blok.n)}</b> · Min{" "}
          <b className="tabular-nums">{fmt(blok.min)}</b> · Maks <b className="tabular-nums">{fmt(blok.max)}</b>
        </p>
      )}
      {beda.length > 0 && (
        <p className="flex flex-wrap items-center gap-2 rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-800">
          {beda.length} sel berumus hasilnya berbeda dengan angka tersimpan (sel yang dirujuk sudah berubah).
          <button type="button" onClick={terapkanBeda} className="rounded-md bg-sky-700 px-2 py-1 font-semibold text-white">Terapkan hasil rumus</button>
        </p>
      )}
      {gagal && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{gagal}</p>}
      {ganti > 0 && (
        <div className="sticky bottom-2 z-30 flex flex-wrap items-center gap-2 rounded-xl border-2 border-amber-300 bg-amber-50 px-3 py-2 text-sm shadow">
          <span className="font-semibold text-amber-900">
            {antre.length > 0 && `${antre.length} perubahan angka`}
            {antre.length > 0 && bantuKotor && " + "}
            {bantuKotor && "rumus/kolom bantu"} belum disimpan
          </span>
          {antre.length > 0 && (
            <span className="text-xs text-amber-800">angka disimpan sebagai penyesuaian: “{keterangan || "Penyesuaian akunting"}” (angka POS tetap utuh, tercatat di riwayat)</span>
          )}
          <span className="ml-auto flex gap-2">
            <button type="button" disabled={pending || simpanBantuJalan} onClick={batalkan} className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 disabled:opacity-50">
              Batalkan semua
            </button>
            <button type="button" disabled={pending || simpanBantuJalan} onClick={simpan} className="rounded-lg bg-matur-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
              {pending || simpanBantuJalan ? "Menyimpan…" : "💾 Simpan semua"}
            </button>
          </span>
        </div>
      )}
    </div>
  );
}
