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
