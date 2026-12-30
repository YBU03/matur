// Angka & rumus sederhana di sel spreadsheet (format Indonesia): "15.000", "1.250,5", "=15000+3.500", "=(2*12.000)-500".
// Hasilnya selalu ANGKA (yang disimpan), bukan rumusnya — supaya aturan koreksi (delta) tetap aman. Tanpa eval().

/** "15.000" → 15000; "1.250,5" → 1250.5; "15000" → 15000; "Rp 7.500" → 7500. */
export function angkaId(teks: string): number | null {
  let t = teks.replace(/rp/gi, "").replace(/\s/g, "");
  if (!t) return null;
  const neg = /^-/.test(t) || /^\(.*\)$/.test(t);
  t = t.replace(/[()\-+]/g, "");
  if (!/^[\d.,]+$/.test(t)) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}

/** Hitung rumus sederhana (+ − × ÷ dan kurung). Mengembalikan null bila tidak valid. */
export function hitungRumusSel(input: string): number | null {
  const teks = String(input ?? "").trim();
  if (!teks.startsWith("=")) return angkaId(teks);
  const src = teks.slice(1).replace(/\s/g, "").replace(/×/g, "*").replace(/[÷:]/g, "/").replace(/x/gi, "*");
  if (!src || !/^[\d.,+\-*/()]+$/.test(src)) return null;
  let i = 0;
  const angka = (): number | null => {
    const m = /^[\d.,]+/.exec(src.slice(i));
    if (!m) return null;
    i += m[0].length;
    return angkaId(m[0]);
  };
  const faktor = (): number | null => {
    if (src[i] === "-") {
      i++;
      const v = faktor();
      return v === null ? null : -v;
    }
    if (src[i] === "+") {
      i++;
      return faktor();
    }
    if (src[i] === "(") {
      i++;
      const v = ekspresi();
      if (v === null || src[i] !== ")") return null;
      i++;
      return v;
    }
    return angka();
  };
  const suku = (): number | null => {
    let v = faktor();
    while (v !== null && (src[i] === "*" || src[i] === "/")) {
      const op = src[i++];
      const w = faktor();
      if (w === null || (op === "/" && w === 0)) return null;
      v = op === "*" ? v * w : v / w;
    }
    return v;
  };
  const ekspresi = (): number | null => {
    let v = suku();
    while (v !== null && (src[i] === "+" || src[i] === "-")) {
      const op = src[i++];
      const w = suku();
      if (w === null) return null;
      v = op === "+" ? v + w : v - w;
    }
    return v;
  };
  const hasil = ekspresi();
  if (hasil === null || i !== src.length || !Number.isFinite(hasil)) return null;
  return Math.round(hasil * 100) / 100;
}

// ───────────────────────── Rumus ala Excel (tanpa eval) ─────────────────────────
// Mendukung: + − × ÷ ^ %, kurung, rujukan sel (C5), rentang (C2:C10), perbandingan (= <> < > <= >=),
// fungsi SUM/JUMLAH, AVERAGE/RATA, MIN, MAX, COUNT, ROUND/BULAT, ROUNDUP, ROUNDDOWN, ABS, IF/JIKA, AND, OR.
// Pemisah argumen: titik koma ";" (Excel Indonesia) atau koma ",". Angka: 15.000 / 1.250,5 / 1250.5.

export type RujukanSel = { kol: number; baris: number }; // kol 0 = A, baris 0 = baris data pertama (label 1)
export type HasilRumus = { nilai: number } | { galat: string };

export const hurufKe = (s: string) => [...s.toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
export const keHuruf = (n: number) => {
  let s = "";
  for (let x = n + 1; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
};

type Tok = { t: "num"; v: number } | { t: "ref"; v: RujukanSel } | { t: "fn"; v: string } | { t: "op"; v: string };

function token(src: string): Tok[] | string {
  const out: Tok[] = [];
  let i = 0;
  let dalam = 0; // kedalaman kurung fungsi → koma jadi pemisah argumen
  const fnStack: boolean[] = [];
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    const rest = src.slice(i);
    let m = /^([A-Za-z]{1,2})(\d{1,4})(?![A-Za-z(])/.exec(rest);
    if (m) { out.push({ t: "ref", v: { kol: hurufKe(m[1]), baris: Number(m[2]) - 1 } }); i += m[0].length; continue; }
    m = /^([A-Za-z_][A-Za-z0-9_.]*)\s*\(/.exec(rest);
    if (m) { out.push({ t: "fn", v: m[1].toUpperCase() }); fnStack.push(true); dalam++; i += m[0].length; continue; }
    m = dalam > 0 ? /^\d[\d.]*/.exec(rest) : /^\d[\d.]*(,\d+)?/.exec(rest);
    if (m) {
      const n = angkaId(m[0]);
      if (n === null) return `Angka "${m[0]}" tidak valid`;
      out.push({ t: "num", v: n }); i += m[0].length; continue;
    }
    m = /^(<>|<=|>=|[-+*/^%(),;:<>=×÷])/.exec(rest);
    if (m) {
      let v = m[0] === "×" ? "*" : m[0] === "÷" ? "/" : m[0];
      if (v === "(") fnStack.push(false);
      if (v === ")") { if (fnStack.pop()) dalam--; }
      if (v === ",") v = ";";
      out.push({ t: "op", v }); i += m[0].length; continue;
    }
    return `Karakter "${ch}" tidak dikenal`;
  }
  return out;
}

const FUNGSI: Record<string, string> = { JUMLAH: "SUM", RATA: "AVERAGE", "RATA.RATA": "AVERAGE", RATARATA: "AVERAGE", BULAT: "ROUND", JIKA: "IF", DAN: "AND", ATAU: "OR", HITUNG: "COUNT" };

/** Hitung rumus. `ambil` membaca nilai sel lain (null = kosong/teks). Tanpa `ambil`, rujukan sel ditolak. */
export function hitungRumus(input: string, ambil?: (r: RujukanSel) => number | null): HasilRumus {
  const teks = String(input ?? "").trim();
  if (!teks.startsWith("=")) {
    const n = angkaId(teks);
    return n === null ? { galat: "Bukan angka" } : { nilai: n };
  }
  const tk = token(teks.slice(1));
  if (typeof tk === "string") return { galat: tk };
  let p = 0;
  const lihat = () => tk[p];
  const isOp = (v: string) => lihat()?.t === "op" && lihat()!.v === v;
  type Nilai = number | number[];
  const skalar = (v: Nilai) => (Array.isArray(v) ? v.reduce((a, b) => a + b, 0) : v);
  const baca = (r: RujukanSel) => {
    if (!ambil) throw new Error("Rujukan sel tidak tersedia di sini");
    if (r.baris < 0 || r.kol < 0) throw new Error("#REF! rujukan sel tidak valid");
    return ambil(r);
  };
  const primer = (): Nilai => {
    const t = tk[p++];
    if (!t) throw new Error("Rumus belum lengkap");
    if (t.t === "num") return t.v;
    if (t.t === "ref") {
      if (isOp(":")) {
        p++;
        const b = tk[p++];
        if (b?.t !== "ref") throw new Error("Rentang tidak valid, contoh C2:C10");
        const xs: number[] = [];
        for (let k = Math.min(t.v.kol, b.v.kol); k <= Math.max(t.v.kol, b.v.kol); k++)
          for (let r = Math.min(t.v.baris, b.v.baris); r <= Math.max(t.v.baris, b.v.baris); r++) {
            const v = baca({ kol: k, baris: r });
            if (v !== null) xs.push(v);
          }
        return xs;
      }
      return baca(t.v) ?? 0;
    }
    if (t.t === "fn") {
      const nama = FUNGSI[t.v] ?? t.v;
      const args: Nilai[] = [];
      if (!isOp(")")) {
        args.push(banding());
        while (isOp(";")) { p++; args.push(banding()); }
      }
      if (!isOp(")")) throw new Error(`Kurung tutup ")" untuk ${t.v} hilang`);
      p++;
      const datar = args.flatMap((a) => (Array.isArray(a) ? a : [a]));
      const s = (i: number) => skalar(args[i] ?? 0);
      const bulat = (x: number, d: number, f: (n: number) => number) => f(x * 10 ** d) / 10 ** d;
      switch (nama) {
        case "SUM": return datar.reduce((a, b) => a + b, 0);
        case "AVERAGE": if (!datar.length) throw new Error("#DIV/0! tidak ada angka"); return datar.reduce((a, b) => a + b, 0) / datar.length;
        case "MIN": return datar.length ? Math.min(...datar) : 0;
        case "MAX": return datar.length ? Math.max(...datar) : 0;
        case "COUNT": return datar.length;
        case "ABS": return Math.abs(s(0));
        case "ROUND": return bulat(s(0), s(1), Math.round);
        case "ROUNDUP": return bulat(s(0), s(1), (n) => Math.sign(n) * Math.ceil(Math.abs(n)));
        case "ROUNDDOWN": return bulat(s(0), s(1), Math.trunc);
        case "IF": if (args.length < 2) throw new Error("IF perlu minimal 2 bagian: IF(syarat; jika benar; jika salah)"); return s(0) ? s(1) : s(2);
        case "AND": return datar.every(Boolean) ? 1 : 0;
        case "OR": return datar.some(Boolean) ? 1 : 0;
        default: throw new Error(`Fungsi ${t.v} belum didukung`);
      }
    }
    if (t.v === "(") {
      const v = banding();
      if (!isOp(")")) throw new Error('Kurung tutup ")" hilang');
      p++;
      return v;
    }
    if (t.v === "-") return -skalar(pangkat());
    if (t.v === "+") return skalar(pangkat());
    throw new Error(`Tanda "${t.v}" di posisi yang salah`);
  };
  const persen = (): Nilai => {
    let v = primer();
    while (isOp("%")) { p++; v = skalar(v) / 100; }
    return v;
  };
  const pangkat = (): Nilai => {
    let v = persen();
    while (isOp("^")) { p++; v = skalar(v) ** skalar(persen()); }
    return v;
  };
  const kali = (): Nilai => {
    let v = pangkat();
    while (isOp("*") || isOp("/")) {
      const op = tk[p++].v;
      const w = skalar(pangkat());
      if (op === "/" && w === 0) throw new Error("#DIV/0! pembagian dengan nol");
      v = op === "*" ? skalar(v) * w : skalar(v) / w;
    }
    return v;
  };
  const tambah = (): Nilai => {
    let v = kali();
    while (isOp("+") || isOp("-")) {
      const op = tk[p++].v;
      const w = skalar(kali());
      v = op === "+" ? skalar(v) + w : skalar(v) - w;
    }
    return v;
  };
  const banding = (): Nilai => {
    let v = tambah();
    while (["=", "<>", "<", ">", "<=", ">="].some(isOp)) {
      const op = tk[p++].v;
      const a = skalar(v);
      const b = skalar(tambah());
      v = (op === "=" ? a === b : op === "<>" ? a !== b : op === "<" ? a < b : op === ">" ? a > b : op === "<=" ? a <= b : a >= b) ? 1 : 0;
    }
    return v;
  };
  try {
    const v = skalar(banding());
    if (p !== tk.length) return { galat: "Ada bagian rumus yang tidak dimengerti" };
    if (!Number.isFinite(v)) return { galat: "Hasil bukan angka" };
    return { nilai: Math.round(v * 100) / 100 };
  } catch (e) {
    return { galat: (e as Error).message };
  }
}

/** Daftar rujukan sel yang dipakai rumus (untuk peta ketergantungan & penyimpanan). */
export function rujukanRumus(input: string): RujukanSel[] {
  const teks = String(input ?? "").trim();
  if (!teks.startsWith("=")) return [];
  const tk = token(teks.slice(1));
  if (typeof tk === "string") return [];
  const out: RujukanSel[] = [];
  for (let i = 0; i < tk.length; i++) {
    const t = tk[i];
    if (t.t !== "ref") continue;
    const b = tk[i + 2];
    if (tk[i + 1]?.t === "op" && tk[i + 1].v === ":" && b?.t === "ref") {
      for (let k = Math.min(t.v.kol, b.v.kol); k <= Math.max(t.v.kol, b.v.kol); k++)
        for (let r = Math.min(t.v.baris, b.v.baris); r <= Math.max(t.v.baris, b.v.baris); r++) out.push({ kol: k, baris: r });
      i += 2;
    } else out.push(t.v);
  }
  return out;
}

/**
 * Ubah rujukan huruf+baris menjadi bentuk tetap {kunciKolom@tanggal} agar rumus tetap benar walau urutan kolom berubah,
 * dan sebaliknya. `kolom[i]` = kunci kolom pada huruf ke-i, `baris[i]` = tanggal pada baris ke-i.
 */
export function rumusKeTetap(input: string, kolom: string[], baris: string[]): string | null {
  let gagal = false;
  const s = input.replace(/(?<![A-Za-z0-9_.{@])([A-Za-z]{1,2})(\d{1,4})(?![A-Za-z0-9(])/g, (_m, h: string, n: string) => {
    const k = kolom[hurufKe(h)];
    const t = baris[Number(n) - 1];
    if (!k || !t) { gagal = true; return _m; }
    return `{${k}@${t}}`;
  });
  return gagal ? null : s;
}
export function rumusDariTetap(input: string, kolom: string[], baris: string[]): string | null {
  let gagal = false;
  const s = input.replace(/\{([^@{}]+)@(\d{4}-\d{2}-\d{2})\}/g, (_m, k: string, t: string) => {
    const c = kolom.indexOf(k);
    const r = baris.indexOf(t);
    if (c < 0 || r < 0) { gagal = true; return "#REF!"; }
    return `${keHuruf(c)}${r + 1}`;
  });
  return gagal ? null : s;
}
