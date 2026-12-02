export type HalamanRincian = {
  rows: Record<string, unknown>[];
  total: number;
  sidik: string;
};

/** Never return a partial export or combine pages from different revisions. */
export async function lengkapiRincian(
  awal: HalamanRincian,
  baca: (
    offset: number,
    limit: number,
    sidik: string,
  ) => Promise<HalamanRincian>,
  kemajuan: (jumlah: number) => void = () => {},
  signal?: AbortSignal,
): Promise<HalamanRincian> {
  const pastikanAktif = () => {
    if (signal?.aborted) throw new Error("Pemuatan dibatalkan.");
  };
  pastikanAktif();
  const rows = [...awal.rows];
  while (rows.length < awal.total) {
    pastikanAktif();
    const page = await baca(rows.length, 500, awal.sidik);
    pastikanAktif();
    if (
      page.sidik !== awal.sidik ||
      page.total !== awal.total ||
      !page.rows.length
    )
      throw new Error(
        "Data berubah atau rincian belum lengkap. Muat ulang laporan.",
      );
    rows.push(...page.rows);
    if (rows.length > awal.total)
      throw new Error("Jumlah rincian tidak cocok. Muat ulang laporan.");
    kemajuan(rows.length);
  }
  pastikanAktif();
  const akhir = await baca(0, 1, awal.sidik);
  pastikanAktif();
  if (akhir.sidik !== awal.sidik || akhir.total !== awal.total)
    throw new Error("Data berubah. Muat ulang laporan agar ekspor konsisten.");
  return { ...awal, rows };
}
