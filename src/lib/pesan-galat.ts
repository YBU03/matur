/** Ubah error teknis menjadi pesan yang bisa dipahami pengguna. */
export function pesanGalat(e: unknown, cadangan = "Data belum dapat dimuat"): string {
  const m = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  if (/Server Action .* was not found|Failed to find Server Action/i.test(m))
    return "Aplikasi baru saja diperbarui. Muat ulang halaman (tekan tombol Muat ulang di bawah atau F5), lalu coba lagi.";
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return "Koneksi terputus. Periksa internet lalu coba lagi.";
  return m || cadangan;
}
