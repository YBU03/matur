import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { filterMeeting, hariMeetingWib, type MeetingRingkas } from "../meeting-tampilan";
import { MeetingLaporanView } from "@/app/(app)/meeting-laporan/view";
const laporan=[{id:"r1",outlet_id:"a",nama_outlet:"Outlet A",periode:"2026-11-01"},{id:"r2",outlet_id:"b",nama_outlet:"Outlet B",periode:"2026-10-01"}];
const data: MeetingRingkas[]=[{id:"m1",laporan_id:"r1",judul:"Diskusi November",agenda:"Bahas selisih dan laporan",waktu:"2026-11-30T17:30:00Z",status:"diajukan",jenis:"online",lokasi:"",durasi:30,peserta:["mitra","finance"]},{id:"m2",laporan_id:"r2",judul:"Diskusi Oktober",agenda:"Laporan Oktober",waktu:"2026-11-30T08:00:00Z",status:"jadwal_pengganti",jenis:"tatap_muka",lokasi:"Outlet B",durasi:60,peserta:["other","finance"]}];
describe("meeting list presentation",()=>{
 it("filters by WIB calendar day and outlet while including both waiting states",()=>{
   expect(hariMeetingWib(data[0].waktu)).toBe("2026-12-01");
   expect(filterMeeting(data,laporan,{status:"menunggu"}).rows).toHaveLength(2);
   expect(filterMeeting(data,laporan,{outlet:"a",dari:"2026-12-01",sampai:"2026-12-01"}).rows.map(m=>m.id)).toEqual(["m1"]);
   expect(filterMeeting(data,laporan,{sampai:"2026-11-30"}).rows.map(m=>m.id)).toEqual(["m2"]);
 });
 it("normalizes invalid and reversed filters without silently inventing a date",()=>{
   expect(filterMeeting(data,laporan,{status:"toString",outlet:"unknown",dari:"2026-02-30"}).filter).toEqual({status:"",outlet:"",dari:"",sampai:""});
   expect(filterMeeting(data,laporan,{dari:"2026-12-02",sampai:"2026-11-29"}).filter).toMatchObject({dari:"2026-11-29",sampai:"2026-12-02"});
 });
 it("partner empty state routes through report selection and never fabricates meetings",()=>{
   const html=renderToStaticMarkup(createElement(MeetingLaporanView,{data:[],laporan:[],mitra:true,sekarang:"2026-11-30T00:00:00Z"}));
   expect(html).toContain("Belum ada jadwal meeting");expect(html).toContain('href="/laporan/rekap"');expect(html).toContain("Hanya meeting yang melibatkan Anda");expect(html).not.toContain("meeting-m1");
 });
 it("filtered list preserves report anchor, pending schedule wording and filter choices",()=>{
   const html=renderToStaticMarkup(createElement(MeetingLaporanView,{data,laporan,mitra:true,pilihan:{outlet:"a",status:"menunggu"},sekarang:"2026-11-30T00:00:00Z"}));
   expect(html).toContain('/laporan/r1/tindak-lanjut#meeting-m1');expect(html).not.toContain('/laporan/r2/tindak-lanjut#meeting-m2');expect(html).toContain("Usulan jadwal");expect(html).toContain("2 peserta");expect(html).toContain('name="outlet"');expect(html).toContain('name="dari"');expect(html).toContain("Jadwal sudah disepakati");
 });
 it("distinguishes no meetings from no filter matches",()=>{
   const html=renderToStaticMarkup(createElement(MeetingLaporanView,{data,laporan,mitra:false,pilihan:{status:"selesai"},sekarang:"2026-11-30T00:00:00Z"}));
   expect(html).toContain("Belum ada meeting sesuai filter");expect(html).toContain("Lihat semua meeting");expect(html).not.toContain("Belum ada jadwal meeting");
 });
});
