// Uji integrasi M1 terhadap sandbox MySQL lokal (dilewati bila MYSQL_UJI_URL tidak diatur, mis. di CI).
//   MYSQL_UJI_URL=mysql://root:sandbox-lokal@127.0.0.1:3307/matoer npx vitest run src/lib/mysql
// Data: salinan sandbox dari supabase/seed.sql (password "sandbox-lokal-123", pepper "pepper-lokal") + database/mysql/test/seed-akses.sql.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RowDataPacket } from "mysql2/promise";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
process.env.MYSQL_SSL ??= "sandbox";

d("M1 auth & akses MySQL", async () => {
  const db = await import("../db");
  const auth = await import("../auth");
  const akses = await import("../akses");
  const PW = "sandbox-lokal-123";
  beforeAll(async () => {
    db.ambilPool(URL_UJI);
    await db.ambilPool().query("DELETE FROM percobaan_login");
  });
  afterAll(async () => { await db.tutupPool(); });

  it("password lama (hash bcrypt dari Supabase) tetap bisa login", async () => {
    const h = await auth.masuk("owner@matur.id", PW, { ip: "10.0.0.1" });
    expect(h.token.length).toBeGreaterThan(30);
    expect(await auth.cekSesi(h.token)).toBe(h.akunId);
  });

  it("PIN kasir lama tetap bisa login (pin:<PIN>:<pepper>)", async () => {
    const h = await auth.masukPin("kasir1@pin.matur.id", "1234", "pepper-lokal");
    expect(await auth.cekSesi(h.token)).toBe(h.akunId);
    await expect(auth.masukPin("barista1@pin.matur.id", "0000", "pepper-lokal")).rejects.toThrow("Invalid login credentials");
  });

  it("email tidak peka huruf besar, password salah ditolak", async () => {
    await expect(auth.masuk("OWNER@Matur.id ", PW)).resolves.toBeTruthy();
    await expect(auth.masuk("owner@matur.id", "salah")).rejects.toMatchObject({ kode: "kredensial_salah" });
    await expect(auth.masuk("tidak-ada@matur.id", PW)).rejects.toMatchObject({ kode: "kredensial_salah" });
  });

  it("5 kali gagal → dikunci 15 menit (anti tebak PIN)", async () => {
    for (let i = 0; i < 5; i++) await auth.masuk("hrd@matur.id", "salah" + i).catch(() => {});
    await expect(auth.masuk("hrd@matur.id", PW)).rejects.toMatchObject({ kode: "terlalu_banyak" });
    await db.ambilPool().query("DELETE FROM percobaan_login WHERE kunci = 'email:hrd@matur.id'");
  });

  it("keluar mencabut sesi; ganti password mencabut sesi lain", async () => {
    const a = await auth.masuk("finance@matur.id", PW);
    const b = await auth.masuk("finance@matur.id", PW);
    await auth.keluar(a.token);
    expect(await auth.cekSesi(a.token)).toBeNull();
    await auth.gantiPassword(b.akunId, "baru-123456", b.token);
    expect(await auth.cekSesi(b.token)).toBe(b.akunId);
    await expect(auth.masuk("finance@matur.id", PW)).rejects.toThrow();
    await auth.gantiPassword(b.akunId, PW);
    expect(await auth.cekSesi(b.token)).toBeNull();
  });

  it("OTP: sekali pakai, salah ditolak", async () => {
    const kode = await auth.buatOtp("spv@matur.id", "recovery");
    expect(kode).toMatch(/^\d{6}$/);
    await expect(auth.verifikasiOtp("spv@matur.id", "000000" === kode ? "111111" : "000000", "recovery")).rejects.toMatchObject({ kode: "otp_salah" });
    const h = await auth.verifikasiOtp("spv@matur.id", kode!, "recovery");
    expect(await auth.cekSesi(h.token)).toBe(h.akunId);
    await expect(auth.verifikasiOtp("spv@matur.id", kode!, "recovery")).rejects.toThrow();
    expect(await auth.buatOtp("tidak-ada@matur.id", "recovery")).toBeNull();
  });

  it("akses: kasir hanya melihat transaksi outletnya; owner melihat semua; tamu tidak melihat apa pun", async () => {
    const id = async (email: string) => ((await db.ambilPool().query<RowDataPacket[]>("SELECT id FROM akun WHERE email = ?", [email]))[0][0].id as string);
    const [kasir, owner] = [await id("kasir1@pin.matur.id"), await id("owner@matur.id")];
    const outletKasir = (await db.ambilPool().query<RowDataPacket[]>("SELECT outlet_id FROM penugasan WHERE pengguna_id = ?", [kasir]))[0][0].outlet_id;
    const trxKasir = await db.denganPengguna(kasir, (c) => akses.baca<{ outlet_id: string }>(c, "transaksi", { kolom: ["outlet_id"] }));
    expect(trxKasir.length).toBeGreaterThan(0);
    expect(new Set(trxKasir.map((t) => t.outlet_id))).toEqual(new Set([outletKasir]));
    const semua = (await db.ambilPool().query<RowDataPacket[]>("SELECT COUNT(*) n FROM transaksi"))[0][0].n;
    expect((await db.denganPengguna(owner, (c) => akses.baca(c, "transaksi", { kolom: ["id"] }))).length).toBe(Number(semua));
    expect(await db.denganPengguna(null, (c) => akses.baca(c, "transaksi", { kolom: ["id"] }))).toEqual([]);
    // @uid tidak bocor ke pemakai koneksi berikutnya
    expect((await db.ambilPool().query<RowDataPacket[]>("SELECT @uid u"))[0][0].u).toBeNull();
  });

  it("akses tulis (WITH CHECK): kasir tidak boleh mencatat biaya outlet lain", async () => {
    const [[k]] = await db.ambilPool().query<RowDataPacket[]>("SELECT t.pengguna_id, t.outlet_id FROM penugasan t JOIN akun a ON a.id = t.pengguna_id WHERE a.email = 'kasir1@pin.matur.id'");
    const [[lain]] = await db.ambilPool().query<RowDataPacket[]>("SELECT id FROM outlet WHERE id <> ? LIMIT 1", [k.outlet_id]);
    const owner = ((await db.ambilPool().query<RowDataPacket[]>("SELECT id FROM akun WHERE email = 'owner@matur.id'"))[0][0].id) as string;
    expect(await db.denganPengguna(owner, (c) => akses.bolehTulis(c, "biaya_outlet", "INSERT", { outlet_id: lain.id, jumlah: 1000, dibuat_oleh: owner }))).toBe(true);
    expect(await db.denganPengguna(k.pengguna_id, (c) => akses.bolehTulis(c, "biaya_outlet", "INSERT", { outlet_id: lain.id, jumlah: 1000, dibuat_oleh: k.pengguna_id }))).toBe(false);
    expect(await db.denganPengguna(k.pengguna_id, (c) => akses.bolehTulis(c, "biaya_outlet", "INSERT", { outlet_id: k.outlet_id, jumlah: 1000, dibuat_oleh: k.pengguna_id }))).toBe(true);
  });

  it("tabel tanpa kebijakan tertutup untuk akses langsung", () => {
    expect(akses.filterAkses("promo_internal__pesanan", "SELECT")).toBe("FALSE");
  });
});
