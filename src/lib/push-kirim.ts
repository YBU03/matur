import webpush from "web-push";

// Pengiriman Web Push bersama: dipakai route /api/push/kirim dan tugas terjadwal (pengingat shift, stok menipis).
export type PesanPush = { endpoint: string; p256dh: string; auth: string; judul: string; isi: string; url: string };

/** Kirim semua pesan; kembalikan jumlah terkirim dan endpoint yang sudah mati (404/410) untuk dihapus pemanggil. */
export async function kirimPesanPush(pesan: PesanPush[]): Promise<{ terkirim: number; mati: string[] }> {
  webpush.setVapidDetails("mailto:noreply@matoer.app", process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
  const mati: string[] = [];
  let terkirim = 0;
  await Promise.all(
    pesan.map(async (p) => {
      try {
        await webpush.sendNotification({ endpoint: p.endpoint, keys: { p256dh: p.p256dh, auth: p.auth } }, JSON.stringify({ judul: p.judul, isi: p.isi, url: p.url }), { TTL: 3600 });
        terkirim++;
      } catch (e) {
        const kode = (e as { statusCode?: number }).statusCode;
        if (kode === 404 || kode === 410) mati.push(p.endpoint);
      }
    }),
  );
  return { terkirim, mati };
}
