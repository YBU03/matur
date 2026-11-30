export const STATUS_MEETING: Record<string, string> = {
  diajukan: "Menunggu tanggapan", jadwal_pengganti: "Usulan jadwal baru", terjadwal: "Terjadwal", selesai: "Selesai", batal: "Dibatalkan",
};
export type MeetingRingkas = { id: string; laporan_id: string; judul: string; agenda: string; waktu: string; status: string; jenis: string; lokasi: string; durasi: number; peserta: string[] };
export type LaporanMeetingRingkas = { id: string; outlet_id: string; nama_outlet: string; periode: string };
export type FilterMeeting = { status?: string; outlet?: string; dari?: string; sampai?: string };
export const hariMeetingWib = (waktu: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(waktu));
export const tanggalMeeting = (waktu: string) => new Date(waktu).toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta", weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const jamMeeting = (waktu: string) => new Date(waktu).toLocaleTimeString("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hour12: false });
const tanggalValid = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10) === v;
export function filterMeeting(data: MeetingRingkas[], laporan: LaporanMeetingRingkas[], sp: FilterMeeting) {
  const f = { status: sp.status === "menunggu" || Object.hasOwn(STATUS_MEETING, sp.status ?? "") ? sp.status! : "", outlet: laporan.some(l => l.outlet_id === sp.outlet) ? sp.outlet! : "", dari: tanggalValid(sp.dari) ? sp.dari! : "", sampai: tanggalValid(sp.sampai) ? sp.sampai! : "" };
  if (f.dari && f.sampai && f.dari > f.sampai) [f.dari, f.sampai] = [f.sampai, f.dari];
  const lm = new Map(laporan.map(l => [l.id, l]));
  const rows = data.filter(m => (!f.status || (f.status === "menunggu" ? ["diajukan","jadwal_pengganti"].includes(m.status) : m.status === f.status)) && (!f.outlet || lm.get(m.laporan_id)?.outlet_id === f.outlet) && (!f.dari || hariMeetingWib(m.waktu) >= f.dari) && (!f.sampai || hariMeetingWib(m.waktu) <= f.sampai));
  return { filter: f, rows };
}
