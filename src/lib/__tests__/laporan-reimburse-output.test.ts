import ExcelJS from "exceljs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync,writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { expect,it,vi } from "vitest";
import { visualLaporan } from "../laporan-tampilan";
import { isiSheetLaporan } from "../laporan-excel";
import { LaporanReimburseRincian } from "@/components/laporan-reimburse-rincian";
import type { Laporan } from "../laporan";
vi.mock("../pdf-kop", async () => ({
 ...(await vi.importActual<typeof import("../pdf-kop")>("../pdf-kop")),
 gambar: async (path:string) => { const b=readFileSync(process.cwd()+"/public"+path);return { url:"data:image/png;base64,"+b.toString("base64"),w:b.readUInt32BE(16),h:b.readUInt32BE(20) }; },
}));
import { buatLaporanKeuanganPdf } from "../laporan-keuangan-pdf";
const l={
 id:"uji",outlet_id:"uji",periode:"2026-11-01",nama_outlet:"Outlet Contoh",mitra:"Mitra Contoh",pj_laporan:"Akunting",karyawan:["Staf"],modal_awal:0,persediaan_awal:0,pembelian:0,persediaan_akhir:0,
 pendapatan:[{nama:"Penjualan tunai",jumlah:20000000}],diskon:0,persen_sedekah:0,sedekah:0,beban:[{nama:"Biaya Operasional",jumlah:175000}],bagi_hasil:[{nama:"Mitra Contoh",persen:55,jumlah:10903750},{nama:"Pengelola",persen:45,jumlah:8921250}],
 transfer:[{keterangan:"Bagi hasil Mitra Contoh",atas_nama:"Mitra Contoh",jumlah:11078750,bank:"Contoh Bank",no_rekening:"0000000000"}],
 tgl_terbit:"2026-12-05",kota_terbit:"Purbalingga",penandatangan:"Contoh Akunting",jabatan_penandatangan:"Akunting",catatan:"DATA SIMULASI PENGUJIAN, BUKAN LAPORAN OUTLET",laba_bersih:null,
 reimburse:[22000,19000,18000,16000,100000].map((jumlah,i)=>({id:randomUUID(),tanggal:`2026-11-${16+i}`,keperluan:["Isi gas","Minyak 1","Minyak 2","Tisu isi 3","Token"][i],jumlah,kategori:"Biaya Operasional",penerima_key:"transfer:1",penerima_nama:"Mitra Contoh",sudah_tercatat:false})),
} satisfies Laporan;
const pt={nama:"CV. Hazna Berkah Indonesia",alamat:"Alamat contoh",email:null,telepon:null};
it("screen and Excel retain all five expense lines and separate reimbursement from the combined transfer",async()=>{
 const html=renderToStaticMarkup(createElement(LaporanReimburseRincian,{laporan:l}));
 for(const s of ["Isi gas","Minyak 1","Minyak 2","Tisu isi 3","Token","175.000","Mitra Contoh"])expect(html).toContain(s);
 const wb=new ExcelJS.Workbook();const ws=wb.addWorksheet("Laporan Keuangan");isiSheetLaporan(ws,l,pt);
 const reopened=new ExcelJS.Workbook();await reopened.xlsx.load(await wb.xlsx.writeBuffer());
 const text=JSON.stringify(reopened.getWorksheet(1)!.getSheetValues());
 for(const s of ["Isi gas","Minyak 1","Minyak 2","Tisu isi 3","Token","175000","11078750","10903750"])expect(text).toContain(s);
 writeFileSync("/tmp/matoer-reimburse-simulasi.xlsx",Buffer.from(await wb.xlsx.writeBuffer()));
});
it("generates a real PDF with every reimbursement line and the complete total",async()=>{
 const pdf=await buatLaporanKeuanganPdf({l,pt,visual:visualLaporan(l),internal:true});
 const bytes=pdf.output("arraybuffer");
 const text=Buffer.from(bytes).toString("latin1");
 for(const s of ["Isi gas","Minyak 1","Minyak 2","Tisu isi 3","Token","175.000","11.078.750","10.903.750"])expect(text).toContain(s);
 writeFileSync("/tmp/matoer-reimburse-simulasi.pdf",Buffer.from(bytes));
});
