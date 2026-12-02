import type { AnalisisPenjualan, FilterPenjualan } from "./analisis-penjualan";
/** Include unused selections as explicit zeros; never merge by display name. */
export function rincianCampaign(
  data: AnalisisPenjualan,
  filter: FilterPenjualan,
) {
  const ids = filter.campaign_ids ?? [],
    used = data.campaign ?? [];
  const list = data.promo_pilihan.filter(
    (p) =>
      (!ids.length || ids.includes(p.id)) &&
      (!filter.outlet ||
        !p.outlet_ids?.length ||
        p.outlet_ids.includes(filter.outlet)),
  );
  return [
    ...new Map(
      [
        ...list.map((p) => ({
          id: p.id,
          nama: p.nama,
          trx: 0,
          kotor: 0,
          bersih: 0,
          diskon: 0,
          qty: 0,
        })),
        ...used,
      ].map((r) => [r.id, r]),
    ).values(),
  ];
}
