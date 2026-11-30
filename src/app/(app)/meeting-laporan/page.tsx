import { semuaHalaman } from "@/lib/paginasi-laporan";
import { notFound } from "next/navigation";
import { getSession } from "@/lib/session";
import { supabaseServer } from "@/lib/supabase/server";
import { MeetingLaporanView } from "./view";
import type { FilterMeeting, MeetingRingkas, LaporanMeetingRingkas } from "@/lib/meeting-tampilan";
export default async function Page({ searchParams }: { searchParams: Promise<FilterMeeting> }) {
  const s=await getSession();
  if(!s?.active || !["owner","admin_pusat","finance","mitra"].includes(s.active.role)) notFound();
  const sp=await searchParams;const db=await supabaseServer();
  // Both reads retain authenticated RLS. Never use elevated credentials for partner metadata or counts.
  const [data,laporan]=await Promise.all([
    semuaHalaman<MeetingRingkas>((a,b)=>db.from("laporan_meeting").select("id,laporan_id,judul,agenda,waktu,status,jenis,lokasi,durasi,peserta").order("waktu",{ascending:false}).order("id").range(a,b)),
    semuaHalaman<LaporanMeetingRingkas>((a,b)=>db.from("laporan_bulanan").select("id,outlet_id,nama_outlet,periode").eq("mode","asli").is("deleted_at",null).order("periode",{ascending:false}).order("id").range(a,b)),
  ]);
  return <MeetingLaporanView data={data} laporan={laporan} pilihan={sp} mitra={s.active.role==="mitra"} sekarang={new Date().toISOString()}/>;
}
