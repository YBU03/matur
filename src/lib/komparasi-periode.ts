/** Rentang komparasi tervalidasi; tanggal selalu kalender WIB, tanpa konversi zona lokal. */
export type RentangKomparasi = {
  dari: string;
  sampai: string;
  hari: number;
  prevDari: string;
  prevSampai: string;
};
const iso = (d: Date) => d.toISOString().slice(0, 10);
const shift = (s: string, n: number) =>
  iso(new Date(Date.parse(s + "T00:00:00Z") + n * 86400000));
export const hariJakarta = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
const validDate = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  iso(new Date(s)) === s;
export function akhirBulan(bulan: string) {
  const [y, m] = bulan.split("-").map(Number);
  return iso(new Date(Date.UTC(y, m, 0)));
}
export function periodeKomparasi(
  p: string,
  dari?: string,
  sampai?: string,
  today = hariJakarta(),
): RentangKomparasi {
  const bulan = today.slice(0, 7);
  let a = today,
    b = today;
  if (p === "pilih_bulan") {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(dari ?? ""))
      throw new Error("Pilih bulan dan tahun terlebih dahulu.");
    a = dari + "-01";
    b = akhirBulan(dari!);
    if (a > today) throw new Error("Bulan mendatang belum dapat dibandingkan.");
    b = b > today ? today : b;
  } else if (p === "kustom") {
    if (!dari || !sampai || !validDate(dari) || !validDate(sampai))
      throw new Error("Lengkapi tanggal awal dan akhir yang valid.");
    a = dari;
    b = sampai;
    if (a > b)
      throw new Error(
        "Tanggal awal harus sebelum atau sama dengan tanggal akhir.",
      );
    if (b > today)
      throw new Error("Tanggal akhir tidak boleh melewati hari ini.");
  } else if (p === "bulan") a = bulan + "-01";
  else if (p === "bulan_lalu") {
    b = shift(bulan + "-01", -1);
    a = b.slice(0, 7) + "-01";
  } else if (p === "kemarin") a = b = shift(today, -1);
  else if (["7", "30", "90"].includes(p)) a = shift(today, -(Number(p) - 1));
  else if (p !== "hari") throw new Error("Pilihan periode tidak dikenal.");
  const hari = Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1;
  if (hari > 366)
    throw new Error("Pilih rentang maksimal 366 hari untuk satu periode.");
  return {
    dari: a,
    sampai: b,
    hari,
    prevDari: shift(a, -hari),
    prevSampai: shift(a, -1),
  };
}
export function potonganBulan(r: Pick<RentangKomparasi, "dari" | "sampai">) {
  const rows: { dari: string; sampai: string; penuh: boolean }[] = [];
  let a = r.dari;
  while (a <= r.sampai) {
    const akhir = akhirBulan(a.slice(0, 7));
    const b = akhir < r.sampai ? akhir : r.sampai;
    rows.push({ dari: a, sampai: b, penuh: a.endsWith("-01") && b === akhir });
    a = shift(b, 1);
  }
  return rows;
}

/** Pilihan bulan mengikuti kalender, bukan menggeser 30/31 hari ke tengah bulan lain. */
export function komparasiSebelumnya(
  p: string,
  r: RentangKomparasi,
  today = hariJakarta(),
) {
  if (["pilih_bulan", "bulan", "bulan_lalu"].includes(p)) {
    const akhir = shift(r.dari.slice(0, 7) + "-01", -1);
    return periodeKomparasi("pilih_bulan", akhir.slice(0, 7), undefined, today);
  }
  return periodeKomparasi("kustom", r.prevDari, r.prevSampai, today);
}
