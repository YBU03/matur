"use client";
// Mode Spreadsheet Catatan Harian (Jspreadsheet CE, MIT). Tampilan TAMBAHAN di laptop/tablet; tabel lama tetap ada.
// - Sel dari POS / pengeluaran / kas terkunci (abu-abu). Hanya kolom penjualan yang bisa diubah.
// - Perubahan DITAMPUNG dulu (kuning) → Ctrl+Z/Ctrl+Y bisa membatalkan → "Simpan semua" menyimpan lewat jalur koreksi
//   yang sudah ada (delta + keterangan, angka POS tetap utuh). Rumus sederhana "=15000+3500" disimpan sebagai angka.
import "jspreadsheet-ce/dist/jspreadsheet.css";
import "jsuites/dist/jsuites.css";
import { useEffect, useRef, useState } from "react";
import { hitungRumusSel } from "@/lib/rumus-sel";

type Jss = typeof import("jspreadsheet-ce");
type Lembar = ReturnType<Jss> extends (infer W)[] ? W : never;

export type KolomLembar = { key: string; label: string; bisaEdit: boolean; jenis: string; lebar?: number };
export type PerubahanSel = { r: number; c: number; nilai: number; lama: number };

const fmt = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(v);
  if (v === "" || v === null || v === undefined || !Number.isFinite(n)) return String(v ?? "");
  return n ? Math.round(n).toLocaleString("id-ID") : "";
};

export default function LembarSpreadsheet({
  kolom,
  tanggal,
  data,
  tanda,
  total,
  keterangan,
  pending,
  onPilih,
  onBuka,
  onSimpan,
}: {
  kolom: KolomLembar[];
  /** label tanggal per baris */
  tanggal: string[];
  /** nilai per baris × kolom (angka atau teks keterangan) */
  data: (number | string | null)[][];
  /** "koreksi" | "manual" | "" per sel */
  tanda: string[][];
  total: (number | string)[];
  keterangan: string;
  pending: boolean;
  onPilih: (r: number, c: number) => void;
  onBuka: (r: number, c: number) => void;
  onSimpan: (xs: PerubahanSel[]) => Promise<boolean>;
}) {
  const wadah = useRef<HTMLDivElement>(null);
  const lembar = useRef<Lembar | null>(null);
  const asli = useRef(data);
  const [antre, setAntre] = useState<PerubahanSel[]>([]);
  const [blok, setBlok] = useState<{ n: number; jumlah: number } | null>(null);
  const [gagal, setGagal] = useState("");
  // callback terbaru tanpa membangun ulang lembar
  const cb = useRef({ onPilih, onBuka, kolom });
  cb.current = { onPilih, onBuka, kolom };

  const matriks = (d: (number | string | null)[][]) => d.map((row, r) => [tanggal[r] ?? "", ...row.map((v) => v ?? "")]);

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

  // bangun (ulang) lembar bila susunan kolom atau data server berubah — ditunda selama masih ada perubahan belum disimpan
  const susunan = kolom.map((k) => `${k.key}:${k.bisaEdit}:${k.lebar ?? ""}`).join("|") + `#${tanggal.join(",")}`;
  const sidik = JSON.stringify(data) + JSON.stringify(tanda) + JSON.stringify(total);
  const [sidikAktif, setSidikAktif] = useState(sidik);
  useEffect(() => {
    if (!antre.length && sidikAktif !== sidik) setSidikAktif(sidik);
  }, [sidik, sidikAktif, antre.length]);
  useEffect(() => {
    let batal = false;
    const el = wadah.current;
    if (!el) return;
    (async () => {
      const jss = (await import("jspreadsheet-ce")).default as unknown as Jss;
      if (batal || !el) return;
      asli.current = data;
      const ws = jss(el, {
        worksheets: [
          {
            data: matriks(data),
            columns: [
              { title: "Tanggal", type: "text", readOnly: true, width: 90 },
              ...kolom.map((k) => ({
                title: k.label,
                type: (k.jenis === "keterangan" ? "text" : "numeric") as "text" | "numeric",
                readOnly: !k.bisaEdit,
                width: k.lebar ?? (k.jenis === "keterangan" ? 260 : 110),
                align: (k.jenis === "keterangan" ? "left" : "right") as "left" | "right",
                render: (cell: HTMLTableCellElement, value: unknown, x: number, y: number) => {
                  if (k.jenis !== "keterangan") cell.textContent = fmt(value);
                  const lama = asli.current[y]?.[x - 1];
                  const diubah = k.bisaEdit && Number(value) !== Number(lama ?? 0);
                  const t = tanda[y]?.[x - 1];
                  cell.style.backgroundColor = diubah ? "#fde68a" : t === "koreksi" ? "#fef3c7" : t === "manual" ? "#ede9fe" : k.bisaEdit ? "" : "#f5f5f4";
                  cell.style.fontWeight = diubah ? "700" : "";
                },
              })),
            ],
            footers: [["TOTAL", ...total.map((t) => (typeof t === "number" ? fmt(t) : ""))]],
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
            minDimensions: [kolom.length + 1, tanggal.length],
          },
        ],
        contextMenu: () => [],
        parseFormulas: false,
        onbeforechange: (inst, _cell, x, y, nilai) => {
          const k = cb.current.kolom[Number(x) - 1];
          if (!k?.bisaEdit) return inst.getValueFromCoords(Number(x), Number(y));
          const n = hitungRumusSel(String(nilai ?? ""));
          if (n === null) {
            setGagal(`"${String(nilai)}" bukan angka/rumus yang valid. Contoh: 15.000 atau =15000+3500`);
            return inst.getValueFromCoords(Number(x), Number(y));
          }
          setGagal("");
          return n;
        },
        onafterchanges: () => segarkan(),
        onundo: () => segarkan(),
        onredo: () => segarkan(),
        onselection: (inst, x1, y1, x2, y2) => {
          if (x1 >= 1) cb.current.onPilih(y1, x1 - 1);
          let n = 0;
          let jumlah = 0;
          for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++)
            for (let x = Math.max(1, Math.min(x1, x2)); x <= Math.max(x1, x2); x++) {
              const v = Number(inst.getValueFromCoords(x, y));
              if (Number.isFinite(v) && String(inst.getValueFromCoords(x, y)) !== "") {
                n++;
                jumlah += v;
              }
            }
          setBlok(n > 1 ? { n, jumlah } : null);
        },
      } as Parameters<Jss>[1]);
      lembar.current = ws[0];
      setAntre([]);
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
    el.addEventListener("dblclick", dbl);
    return () => {
      batal = true;
      el.removeEventListener("dblclick", dbl);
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
    lembar.current?.setData(matriks(asli.current));
    setAntre([]);
  };
  const simpan = async () => {
    if (!antre.length) return;
    setGagal("");
    if (await onSimpan(antre)) setAntre([]);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-matur-200 bg-white px-3 py-2 text-xs">
        <span className="text-stone-600">
          📊 Mode Spreadsheet · blok sel lalu <b>Ctrl+C</b> salin ke Excel · <b>Ctrl+V</b> tempel · ketik angka atau rumus <b>=15000+3500</b> · <b>Ctrl+Z</b>/<b>Ctrl+Y</b> batal/ulang ·
          klik dua kali sel abu-abu = buka rincian
        </span>
        <span className="ml-auto flex gap-2">
          <span><i className="inline-block size-2.5 rounded-sm bg-stone-100 align-middle" /> terkunci</span>
          <span><i className="inline-block size-2.5 rounded-sm bg-violet-200 align-middle" /> manual/platform</span>
          <span><i className="inline-block size-2.5 rounded-sm bg-amber-100 align-middle" /> disesuaikan</span>
          <span><i className="inline-block size-2.5 rounded-sm bg-amber-300 align-middle" /> belum disimpan</span>
        </span>
      </div>
      <div ref={wadah} className="matoer-lembar overflow-hidden rounded-2xl border border-matur-200 bg-white text-xs" />
      {blok && (
        <p className="text-xs text-stone-600">
          Blok {blok.n} sel · Jumlah <b className="tabular-nums">{fmt(blok.jumlah)}</b> · Rata-rata <b className="tabular-nums">{fmt(blok.jumlah / blok.n)}</b>
        </p>
      )}
      {gagal && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{gagal}</p>}
      {antre.length > 0 && (
        <div className="sticky bottom-2 z-30 flex flex-wrap items-center gap-2 rounded-xl border-2 border-amber-300 bg-amber-50 px-3 py-2 text-sm shadow">
          <span className="font-semibold text-amber-900">{antre.length} perubahan belum disimpan</span>
          <span className="text-xs text-amber-800">disimpan sebagai penyesuaian: “{keterangan || "Penyesuaian akunting"}” (angka POS tetap utuh, tercatat di riwayat)</span>
          <span className="ml-auto flex gap-2">
            <button type="button" disabled={pending} onClick={batalkan} className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 disabled:opacity-50">
              Batalkan semua
            </button>
            <button type="button" disabled={pending} onClick={simpan} className="rounded-lg bg-matur-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
              {pending ? "Menyimpan…" : "💾 Simpan semua"}
            </button>
          </span>
        </div>
      )}
    </div>
  );
}
