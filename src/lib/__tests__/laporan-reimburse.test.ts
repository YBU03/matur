import { expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { totalReimburse, biayaReimburse, tambahBiayaReimburse, transferDenganReimburse, cekReimburse, type ReimburseMitra } from "../laporan-reimburse";
import { penerimaanMitra } from "../penerimaan-mitra";
import { ringkasBayar, hakLaporan, type Bayar } from "../laporan-rekap";
import { pulihkanIsian, type IsianLaporan } from "../laporan-internal";
const transfer = [{ keterangan: "Bagi hasil Mitra", atas_nama: "Mitra", jumlah: 9000000, bank: "Bank", no_rekening: "123" }];
const row = (jumlah = 22000, extra: Partial<ReimburseMitra> = {}): ReimburseMitra => ({ id: randomUUID(), tanggal: "2026-11-16", keperluan: "Isi gas", jumlah, kategori: "Biaya lain lain", penerima_key: "transfer:1", penerima_nama: "Mitra", sudah_tercatat: false, ...extra });
it("November reimbursement is 175000, expensed once and added once to the combined transfer", () => {
  const rows = [22000,19000,18000,16000,100000].map((n) => row(n));
  const base = [{ nama: "Biaya lain lain", jumlah: 500000 }];
  const beban = tambahBiayaReimburse(base, rows);
  const combined = transferDenganReimburse(transfer, rows);
  expect(totalReimburse(rows)).toBe(175000);
  expect(beban).toEqual([{ nama: "Biaya lain lain", jumlah: 675000 }]);
  expect(base[0].jumlah).toBe(500000);
  expect(combined[0].jumlah).toBe(9175000);
  expect(transfer[0].jumlah).toBe(9000000);
  expect(cekReimburse(rows,"2026-11-01",beban,combined)).toBeNull();
  expect(transferDenganReimburse(combined,rows,-1)).toEqual(transfer);
});
it("already recorded costs are not expensed a second time and must be covered by the category", () => {
  const rows = [row(22000,{ sudah_tercatat:true })];
  expect(biayaReimburse(rows)).toEqual([]);
  expect(tambahBiayaReimburse([{ nama: "Biaya lain lain", jumlah:22000 }], rows)[0].jumlah).toBe(22000);
  expect(cekReimburse(rows,"2026-11-01",[],transfer)).toContain("melebihi biaya");
});
it("rejects invalid dates, wrong months, duplicate row IDs, fractional money and missing recipients", () => {
  const r=row();
  for (const rows of [[row(1,{tanggal:"2026-12-01"})],[row(1,{tanggal:"2026-11-99"})],[row(1,{tanggal:"2026-02-30"})],[r,r],[row(1.5)],[row(1,{penerima_key:"transfer:2"})]])
    expect(cekReimburse(rows,"2026-11-01",[{ nama:"Biaya lain lain",jumlah:1000000 }],transfer)).toBeTruthy();
});
it("payment for the combined entitlement settles reimbursement without a second invoice", () => {
  const rows=[row(175000)];
  const hak=hakLaporan({transfer:transferDenganReimburse(transfer,rows),bagi_hasil:[]})[0];
  const paid = { penerima_key:hak.key,hak_snapshot:hak,status:"tercatat",jumlah:9175000,pembulatan:0 } as Bayar;
  expect(ringkasBayar(hak,[paid])).toMatchObject({status:"Lunas",sisa:0,perluCek:false});
  expect(ringkasBayar(hak,[{...paid,status:"batal"}])).toMatchObject({status:"Belum tercatat",sisa:9175000});
});
it("restores reimbursement with automatic draft corrections, while a fresh month starts empty", () => {
  const initial={pend:{},beban:{},stok:{awal:"0",pembelian:"0",akhir:"0",titipan:"0"},info:{},ojol:{},koreksi:"0"} as IsianLaporan;
  const draft={sumber:"otomatis" as const,isian:{...initial,reimburse:[row()]},baseline:initial};
  expect(pulihkanIsian(initial,draft).reimburse).toEqual(draft.isian.reimburse);
  expect(pulihkanIsian(initial,null).reimburse).toBeUndefined();
});

it("reimbursements are excluded from investment returns on BEP", () => {
  const rows=[row(175000)];
  const report={ periode:"2026-11-01", transfer:transferDenganReimburse(transfer,rows),reimburse:rows,bagi_hasil:[] };
  expect(penerimaanMitra([report],"Mitra")[0].total).toBe(9000000);
});
