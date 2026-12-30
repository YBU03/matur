// Menggambar grafik sederhana ke canvas (PNG) untuk disisipkan ke PDF & Excel. Hanya di browser.
const WARNA = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"];
const fmt = (n: number) => (Math.abs(n) >= 1e6 ? (n / 1e6).toFixed(1).replace(".", ",") + " jt" : Math.abs(n) >= 1e3 ? Math.round(n / 1e3) + " rb" : String(Math.round(n * 10) / 10).replace(".", ","));

function kanvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w * 2;
  c.height = h * 2;
  const g = c.getContext("2d")!;
  g.scale(2, 2);
  g.fillStyle = "#fff";
  g.fillRect(0, 0, w, h);
  g.font = "12px sans-serif";
  return { c, g };
}

/** Batang horizontal: label kiri, nilai di ujung batang. */
export function grafikBatang(judul: string, data: { label: string; nilai: number }[], w = 900) {
  const baris = 26;
  const h = 46 + data.length * baris + 10;
  const { c, g } = kanvas(w, h);
  g.fillStyle = "#1c1917";
  g.font = "bold 15px sans-serif";
  g.fillText(judul, 12, 24);
  g.font = "12px sans-serif";
  const kiri = 230, kanan = w - 80;
  const max = Math.max(1, ...data.map((d) => d.nilai));
  data.forEach((d, i) => {
    const y = 46 + i * baris;
    g.fillStyle = "#292524";
    const label = d.label.length > 34 ? d.label.slice(0, 33) + "…" : d.label;
    g.fillText(label, 12, y + 15);
    const lebar = ((kanan - kiri) * d.nilai) / max;
    g.fillStyle = WARNA[1];
    g.fillRect(kiri, y + 3, Math.max(1, lebar), baris - 8);
    g.fillStyle = "#57534e";
    g.fillText(fmt(d.nilai), kiri + lebar + 6, y + 15);
  });
  return c.toDataURL("image/png");
}

/** Garis per seri dengan sumbu tanggal/jam. */
export function grafikGaris(judul: string, label: string[], seri: { nama: string; nilai: number[] }[], w = 900, h = 320) {
  const { c, g } = kanvas(w, h);
  g.fillStyle = "#1c1917";
  g.font = "bold 15px sans-serif";
  g.fillText(judul, 12, 24);
  g.font = "11px sans-serif";
  const L = 56, R = w - 16, T = 50, B = h - 44;
  const max = Math.max(1, ...seri.flatMap((s) => s.nilai));
  g.strokeStyle = "#ece9e2";
  g.fillStyle = "#57534e";
  for (let i = 0; i <= 4; i++) {
    const y = B - ((B - T) * i) / 4;
    g.beginPath();
    g.moveTo(L, y);
    g.lineTo(R, y);
    g.stroke();
    g.fillText(fmt((max * i) / 4), 8, y + 4);
  }
  const x = (i: number) => (label.length < 2 ? (L + R) / 2 : L + ((R - L) * i) / (label.length - 1));
  const langkah = Math.max(1, Math.ceil(label.length / 12));
  label.forEach((l, i) => i % langkah === 0 && g.fillText(l, x(i) - 14, B + 16));
  seri.forEach((s, k) => {
    g.strokeStyle = WARNA[k % WARNA.length];
    g.lineWidth = 2;
    g.beginPath();
    s.nilai.forEach((v, i) => (i ? g.lineTo(x(i), B - ((B - T) * v) / max) : g.moveTo(x(i), B - ((B - T) * v) / max)));
    g.stroke();
    g.fillStyle = WARNA[k % WARNA.length];
    g.fillRect(L + k * 170, h - 18, 12, 4);
    g.fillStyle = "#292524";
    g.fillText(s.nama.length > 22 ? s.nama.slice(0, 21) + "…" : s.nama, L + k * 170 + 16, h - 13);
  });
  return c.toDataURL("image/png");
}
