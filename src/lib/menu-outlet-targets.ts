/** Resolve the current outlet selection; never trust a list submitted by the browser. */
export function menuOutletTargets(
  availableIds: string[],
  selectedIds: string[],
  allOutlets: boolean,
): { ids: string[]; error?: string } {
  const available = new Set(availableIds);
  if (!Array.isArray(selectedIds) || availableIds.length > 100) return { ids: [], error: "Pilihan outlet terlalu banyak atau tidak valid." };
  if (allOutlets) {
    if (!availableIds.length) return { ids: [], error: "Belum ada outlet yang tersedia." };
    return { ids: availableIds };
  }
  if (!selectedIds.length) return { ids: [], error: "Pilih minimal satu outlet." };
  if (selectedIds.length > 100 || new Set(selectedIds).size !== selectedIds.length || selectedIds.some((id) => !available.has(id)))
    return { ids: [], error: "Pilihan outlet tidak valid. Muat ulang halaman dan pilih kembali." };
  return { ids: selectedIds };
}
