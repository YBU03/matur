// Uji pembanding M5d-2: tugas terjadwal (pg_cron) & retensi foto absensi, dijalankan sebagai service_role.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { lit, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 600000;
const ID = (n: number) => `0e000000-0000-4000-8000-0000000012${String(n).padStart(2, "0")}`;
const MENU_DIPAKAI = "01c84b77-d943-42d7-966c-c565a7a8ace3", KAT = "0be561e3-36af-4663-a2a8-5b38b3651e1f";
const KUNCI = "c".repeat(64);
const MULAI = Date.now();
/** waktu tetap relatif awal uji (sama persis di kedua sisi) */
const lalu = (jam: number) => `'${new Date(MULAI - jam * 3600000).toISOString().replace("T", " ").replace("Z", "")}'`;

function fixture(sql: string[], pgSaja: string[] = [], mySaja: (c: PoolConnection) => Promise<void> = async () => {}) {
  const my = (s: string) => s.replace(/(?<!:)\btrue\b/g, "1").replace(/(?<!:)\bfalse\b/g, "0").replace(/storage\.objects/g, "storage__objects").replace(/ overriding system value/g, "")
    .replace(/now\(\) - interval '(\d+) (days|hours)'/g, (_, n, u) => `UTC_TIMESTAMP(6) - INTERVAL ${n} ${u === "days" ? "DAY" : "HOUR"}`)
    .replace(/\(now\(\) at time zone 'Asia\/Jakarta'\)::date - (\d+)/g, (_, n) => `DATE(UTC_TIMESTAMP() + INTERVAL 7 HOUR) - INTERVAL ${n} DAY`);
  return {
    pg: ["set session_replication_role = replica", ...sql, ...pgSaja, "set session_replication_role = origin"].join(";\n"),
    my: async (c: PoolConnection) => { for (const s of sql.map(my)) await c.query(s); await mySaja(c); },
  };
}

d("M5d-2: tugas terjadwal (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  const RH = await import("../rahasia");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const rpc = (nama: string, args: Record<string, unknown>, cast: Record<string, string> = {}) => [
    `select ${nama}(${Object.entries(args).map(([kk, v]) => `${kk} => ${cast[kk]?.endsWith("[]") && Array.isArray(v) ? `array[${v.map((x) => `'${x}'`).join(",")}]::${cast[kk]}` : `${lit(v)}${cast[kk] ? `::${cast[kk]}` : ""}`}`).join(", ")})`,
    (k: Konteks) => R.panggilRpc(k, nama, args)] as const;

  it("tutup_kas_otomatis", { timeout: T }, async () => {
    const { banding, id, o1, o2 } = u;
    const fx = fixture([
      `insert into sesi_kas(id, outlet_id, kasir_id, mode, pos_tim, modal_laci, dibuka_at, batas_at, tanggal_shift) values ('${ID(1)}', '${o2}', '${id.kasir1}', 'asli', true, 100000, ${lalu(30)}, ${lalu(20)}, (now() at time zone 'Asia/Jakarta')::date - 1)`,
      `insert into sesi_kas(id, outlet_id, kasir_id, mode, pos_tim, modal_laci, dibuka_at, batas_at, tanggal_shift) values ('${ID(2)}', '${o1}', '${id.kasir2}', 'asli', false, 0, ${lalu(30)}, ${lalu(20)}, (now() at time zone 'Asia/Jakarta')::date - 1)`,
      `insert into transaksi(id, outlet_id, sesi_kas_id, nomor, kanal, subtotal, total, status, mode) values ('${ID(3)}', '${o2}', '${ID(1)}', 901, 'langsung', 50000, 50000, 'lunas', 'asli')`,
      `insert into pembayaran(id, transaksi_id, metode, nominal) values ('${ID(4)}', '${ID(3)}', 'tunai', 30000), ('${ID(5)}', '${ID(3)}', 'qris', 20000)`,
      `insert into biaya_outlet(id, outlet_id, kategori_id, jumlah, sumber, sesi_kas_id, mode) values ('${ID(6)}', '${o2}', '${KAT}', 7000, 'laci', '${ID(1)}', 'asli')`,
      `insert into pos_kas_keluar(id, sesi_id, jumlah, waktu, penyetor_id) values ('${ID(7)}', '${ID(1)}', 5000, ${lalu(25)}, '${id.kasir1}')`,
    ]);
    const [p, m] = rpc("tutup_kas_otomatis", {});
    await banding("tutup kas otomatis", "layanan", p, m, { pg: fx.pg, my: fx.my, harusOk: true });
    await banding("tutup kas ditolak untuk owner", "owner", p, m, { pg: fx.pg, my: fx.my });
  });

  it("kosongkan_sampah", { timeout: T }, async () => {
    const { banding } = u;
    const fx = fixture([
      `insert into supplier(id, nama, deleted_at) values ('${ID(10)}', 'Supplier lama', ${lalu(960)}), ('${ID(11)}', 'Supplier baru dihapus', ${lalu(120)})`,
      `insert into karyawan(id, nama, jabatan, deleted_at) values ('${ID(12)}', 'Karyawan lama', 'Barista', ${lalu(744)})`,
      `update menu set deleted_at = ${lalu(960)} where id = '${MENU_DIPAKAI}'`,
    ]);
    const [p, m] = rpc("kosongkan_sampah", {});
    await banding("kosongkan sampah", "layanan", p, m, { pg: fx.pg, my: fx.my, harusOk: true });
  });

  it("retensi foto absensi: antrean, siapkan, selesaikan", { timeout: T }, async () => {
    const { banding, id } = u;
    const fx = fixture([
      `insert into storage.objects(id, bucket_id, name, created_at, metadata) values ('${ID(20)}', 'absensi', '${id.kasir1}/lama.jpg', ${lalu(960)}, '{"size": 1234}'), ('${ID(21)}', 'absensi', '${id.kasir1}/baru.jpg', ${lalu(48)}, '{"size": 99}'), ('${ID(22)}', 'profil', '${id.kasir1}/lama.jpg', ${lalu(960)}, '{}')`,
    ], [`select vault.update_secret((select id from vault.secrets where name = 'retensi_foto_absen_secret'), '${KUNCI}')`],
    async (c) => { await RH.buatRahasia(c, KUNCI, "retensi_foto_absen_secret"); await c.query("UPDATE storage__objects SET ukuran = 1234 WHERE id = ?", [ID(20)]); await c.query("UPDATE storage__objects SET ukuran = 99 WHERE id = ?", [ID(21)]); });
    const [p1, m1] = rpc("antrean_foto_absen_bersih", { p_kunci: KUNCI });
    await banding("antrean retensi", "layanan", p1, m1, { pg: fx.pg, my: fx.my, harusOk: true });
    const [p2, m2] = rpc("antrean_foto_absen_bersih", { p_kunci: "d".repeat(64) });
    await banding("antrean kunci salah", "layanan", p2, m2, { pg: fx.pg, my: fx.my });
    await banding("antrean bukan service", "owner", p1, m1, { pg: fx.pg, my: fx.my });
    const buangId = (h: unknown) => (h && typeof h === "object" ? { ...(h as object), id: (h as { id: unknown }).id == null ? null : "•" } : h);
    const [p3, m3] = rpc("foto_absen_siapkan_hapus", { p_paths: [`${id.kasir1}/lama.jpg`, `${id.kasir1}/baru.jpg`], p_otomatis: true, p_kunci: KUNCI }, { p_paths: "text[]" });
    await banding("siapkan otomatis", "layanan", p3, m3, { pg: fx.pg, my: fx.my, harusOk: true, abaikan: ["log_aktivitas.entitas_id"], hasil: buangId });
    const [p4, m4] = rpc("foto_absen_siapkan_hapus", { p_paths: [`${id.kasir1}/lama.jpg`, `${id.kasir1}/baru.jpg`], p_otomatis: false }, { p_paths: "text[]" });
    await banding("siapkan manual owner", "owner", p4, m4, { pg: fx.pg, my: fx.my, harusOk: true, abaikan: ["log_aktivitas.entitas_id"], hasil: buangId });
    await banding("siapkan manual kasir ditolak", "kasir1", p4, m4, { pg: fx.pg, my: fx.my });
    const fxS = fixture([`insert into log_aktivitas(id, pengguna_id, aksi, entitas, entitas_id, nilai_baru) overriding system value values (99999901, '${id.owner}', 'hapus_foto_absen_dimulai', 'storage.absensi', '${ID(30)}', '{"status": "menunggu", "otomatis": false, "jumlah": 1, "files": []}')`]);
    const [p5, m5] = rpc("foto_absen_selesaikan_hapus", { p_id: ID(30), p_berhasil: true }, { p_id: "uuid" });
    await banding("selesaikan manual", "owner", p5, m5, { pg: fxS.pg, my: fxS.my, harusOk: true, abaikan: ["log_aktivitas.nilai_baru"] });
    await banding("selesaikan orang lain", "adminpusat", p5, m5, { pg: fxS.pg, my: fxS.my });
  });

  it("jalankanRetensiFoto & hapus manual (ujung ke ujung, backend disk)", { timeout: T }, async () => {
    const { id, db } = u;
    const { mkdtempSync, rmSync, existsSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { tmpdir } = await import("node:os");
    const B = await import("../berkas/index");
    const TG = await import("../tugas");
    const dir = mkdtempSync(join(tmpdir(), "retensi-"));
    B.aturBackend(new B.BackendDisk(dir));
    const ABS = "16630516-7185-4cc5-8605-f7a02eb0d58a";
    const lama = `${id.kasir1}/uji-retensi-lama.jpg`, baru = `${id.kasir1}/uji-retensi-baru.jpg`, manual = `${id.kasir1}/uji-retensi-manual.jpg`;
    const p = db.ambilPool();
    const bersih = async () => {
      await p.query("DELETE FROM storage__objects WHERE bucket_id = 'absensi' AND name LIKE ?", [`${id.kasir1}/uji-retensi-%`]);
      await p.query("DELETE FROM rahasia_app WHERE nama = 'retensi_foto_absen_secret'");
      await p.query("UPDATE absensi SET masuk_foto = NULL WHERE id = ?", [ABS]);
      await p.query("DELETE FROM log_aktivitas WHERE entitas = 'storage.absensi' AND JSON_SEARCH(nilai_baru, 'one', ?, NULL, '$.files[*].path') IS NOT NULL OR (entitas = 'storage.absensi' AND JSON_SEARCH(nilai_baru, 'one', ?, NULL, '$.files[*].path') IS NOT NULL)", [lama, manual]);
    };
    try {
      await bersih();
      await db.denganPengguna(null, (c) => RH.buatRahasia(c, KUNCI, "retensi_foto_absen_secret"));
      for (const [n, jam] of [[lama, 24 * 40], [baru, 24], [manual, 24]] as const) {
        await p.query("INSERT INTO storage__objects (bucket_id, name, ukuran, mimetype, created_at) VALUES ('absensi', ?, 3, 'image/jpeg', UTC_TIMESTAMP(6) - INTERVAL ? HOUR)", [n, jam]);
        await B.aturBackend(new B.BackendDisk(dir)); await new B.BackendDisk(dir).simpan("absensi", n, Buffer.from("abc"));
      }
      await p.query("UPDATE absensi SET masuk_foto = ? WHERE id = ?", [lama, ABS]); // foto dirujuk absensi → penjaga aktif
      expect(await TG.jalankanRetensiFoto(true)).toEqual({ dry_run: true, eligible_batch: 1 });
      // tanpa log "dimulai", penghapusan langsung ditolak penjaga
      await expect(TG.sebagaiLayanan((k) => B.hapusBerkas(k, "absensi", [lama], { layanan: true }))).rejects.toThrow("proses pembersihan");
      expect(await TG.jalankanRetensiFoto(false)).toEqual({ removed: 1, remaining_batch: 0 });
      expect(existsSync(join(dir, "absensi", ...lama.split("/")))).toBe(false);
      expect(existsSync(join(dir, "absensi", ...baru.split("/")))).toBe(true);
      const [log] = await p.query("SELECT aksi, JSON_UNQUOTE(JSON_EXTRACT(nilai_baru, '$.status')) st FROM log_aktivitas WHERE entitas = 'storage.absensi' AND JSON_SEARCH(nilai_baru, 'one', ?, NULL, '$.files[*].path') IS NOT NULL", [lama]) as unknown as [{ aksi: string; st: string }[]];
      expect(log).toEqual([{ aksi: "hapus_foto_absen", st: "selesai" }]);
      expect((await TG.hapusFotoAbsenManual(id.kasir1, [manual])).status).toBe(403);
      expect((await TG.hapusFotoAbsenManual(id.owner, ["../x"])).status).toBe(400);
      expect(await TG.hapusFotoAbsenManual(id.owner, [manual])).toEqual({ status: 200, body: { removed: 1 } });
      expect(existsSync(join(dir, "absensi", ...manual.split("/")))).toBe(false);
      expect((await TG.ruteTugas("kosongkan-sampah", "salah")).status).toBe(401);
    } finally {
      await bersih();
      B.aturBackend(null);
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
