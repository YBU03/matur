/** Kompres dari piksel kamera, bukan dari JPEG yang sudah dikompres berulang. */
export const TARGET_FOTO_ABSEN = 250 * 1024;
export type FotoAbsen = {
  blob: Blob;
  lebar: number;
  tinggi: number;
  sesuaiTarget: boolean;
};
const jpeg = (canvas: HTMLCanvasElement, kualitas: number) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) =>
        b
          ? resolve(b)
          : reject(
              new Error("Foto belum dapat diproses. Silakan ambil ulang."),
            ),
      "image/jpeg",
      kualitas,
    ),
  );
export async function kompresFotoAbsen(
  sumber: HTMLCanvasElement,
): Promise<FotoAbsen> {
  if (!sumber.width || !sumber.height)
    throw new Error("Gambar kamera belum siap.");
  let terbaik: FotoAbsen | null = null;
  // Batas dimensi dan kualitas menjaga detail wajah; target ukuran bukan batas paksa.
  for (const maksimum of [960, 800, 720]) {
    const skala = Math.min(1, maksimum / Math.max(sumber.width, sumber.height));
    const lebar = Math.max(1, Math.round(sumber.width * skala));
    const tinggi = Math.max(1, Math.round(sumber.height * skala));
    if (terbaik && lebar === terbaik.lebar && tinggi === terbaik.tinggi)
      continue;
    const canvas = document.createElement("canvas");
    canvas.width = lebar;
    canvas.height = tinggi;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Perangkat belum dapat memproses foto.");
    ctx.drawImage(sumber, 0, 0, lebar, tinggi);
    for (const kualitas of [0.84, 0.78, 0.72]) {
      const blob = await jpeg(canvas, kualitas);
      const hasil: FotoAbsen = {
        blob,
        lebar,
        tinggi,
        sesuaiTarget: blob.size <= TARGET_FOTO_ABSEN,
      };
      if (!terbaik || blob.size < terbaik.blob.size) terbaik = hasil;
      if (hasil.sesuaiTarget) return hasil;
    }
  }
  return terbaik!;
}
