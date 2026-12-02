/** Compare small revisions before requesting expensive server-rendered data. */
export function pantauPerubahan({
  baca,
  segarkan,
  aktif,
  awal = null,
}: {
  baca: () => Promise<string>;
  segarkan: () => void;
  aktif: () => boolean;
  awal?: string | null;
}) {
  let sidik = awal;
  let berjalan = false;
  let ulang = false;
  let tutup = false;
  let kotor = false;
  let terakhir = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const jadwalkan = () => {
    if (timer || tutup || !kotor || !aktif()) return;
    timer = setTimeout(
      () => {
        timer = undefined;
        if (tutup || !aktif()) return;
        kotor = false;
        terakhir = Date.now();
        segarkan();
      },
      Math.max(400, 5000 - (Date.now() - terakhir)),
    );
  };
  const periksa = async () => {
    if (tutup || !aktif()) return;
    if (berjalan) {
      ulang = true;
      return;
    }
    berjalan = true;
    try {
      const baru = await baca();
      if (tutup) return;
      if (baru !== sidik) {
        sidik = baru;
        kotor = true;
      }
      jadwalkan();
    } catch {
      // Keep the last good data; the next signal/fallback retries the small read.
    } finally {
      berjalan = false;
      if (ulang && !tutup) {
        ulang = false;
        void periksa();
      }
    }
  };
  return {
    periksa,
    tutup: () => {
      tutup = true;
      clearTimeout(timer);
    },
  };
}
