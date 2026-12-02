import type { PromoQuote } from "./promo";
/** Intent kasir tetap berlaku walau quote tidak ada, berganti keranjang, atau gagal dimuat. */
export function voucherBelumSiap(
  dipilih: string | null,
  quote: PromoQuote | null,
) {
  return (
    !!dipilih &&
    (!quote ||
      quote.promo_id !== dipilih ||
      quote.cakupan !== "transaksi" ||
      quote.diskon <= 0)
  );
}
