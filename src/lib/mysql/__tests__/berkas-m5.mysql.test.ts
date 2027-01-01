// Uji M5c: kebijakan file (port storage.objects RLS) dibandingkan dengan PostgreSQL per (pengguna, bucket, nama, aksi);
// operasi unggah/unduh/hapus/tautan bertanda di backend disk sementara.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { siapkanUji } from "./banding-rpc";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 900000;
const PG = (process.env.PG_CMD ?? "docker exec -i supabase_db_sblocal psql -U postgres -X -q").split(" ");
const ID = (n: number) => `0e000000-0000-4000-8000-0000000011${String(n).padStart(2, "0")}`;
const P1 = "dff579b1-1ce2-453d-b559-ec8f45fda782", LAP = "00f22ec4-2e29-4ed6-bb11-8b942196220f";
type Kasus = { siapa: string; aksi: "baca" | "unggah" | "ganti" | "hapus"; b: string; n: string };

d("M5c: penyimpanan file", async () => {
  const db = await import("../db");
  const B = await import("../berkas/index");
  const K = await import("../berkas/kebijakan");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  let dir = "";
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); dir = mkdtempSync(join(tmpdir(), "berkas-")); B.aturBackend(new B.BackendDisk(dir)); });
  afterAll(async () => { B.aturBackend(null); rmSync(dir, { recursive: true, force: true }); await u.db.tutupPool(); });

  it("kebijakan = RLS storage.objects", { timeout: T }, async () => {
    const { id, o1, o2 } = u;
    const kini = new Date(Date.now() - 60000).toISOString().replace("T", " ").slice(0, 19);
    const objek: [string, string, string][] = [
      ["absensi", `${id.kasir1}/masuk.jpg`, kini], ["absensi", `${id.kasir2}/masuk.jpg`, kini],
      ["proyek", `${P1}/belanja/${ID(1)}/nota.jpg`, kini], ["proyek", `${P1}/belanja/${ID(2)}/yatim.jpg`, kini],
      ["proyek", `${P1}/desain/d.png`, kini], ["proyek", `${P1}/dokumen/k.pdf`, kini],
      ["proyek", `${P1}/${ID(3)}/progres-ok.jpg`, kini], ["proyek", `${P1}/${ID(3)}/progres-tunggu.jpg`, kini],
      ["profil", `${id.kasir1}/foto.jpg`, kini], ["profil", `${id.owner}/foto.jpg`, kini],
      ["dokumen-gudang", `logo/${ID(4)}.png`, kini],
      ["operasional-bukti", `setoran/${o1}/${id.kasir1}/baru.jpg`, kini], ["operasional-bukti", `kiriman/${o1}/${id.kasir1}/lama.jpg`, "2026-01-01 00:00:00"],
      ["snap-sandbox-bukti", `${id.finance}/b.pdf`, kini], ["subsidi-bukti", `${id.finance}/s.pdf`, kini],
      ["stok-outlet-bukti", `${o1}/${id.spv}/${ID(5)}.jpg`, kini], ["menu", "kopi.jpg", kini], ["qris", `${o1}.png`, kini],
      ["laporan-bukti-bayar", `${LAP}/${id.finance}/bukti.pdf`, kini],
    ];
    const data = [
      `insert into belanja_proyek(id, proyek_id, tanggal, toko, penanggung_jawab, total, dibuat_oleh, nama_pencatat, permintaan_awal, nota_path) values ('${ID(1)}', '${P1}', '2026-11-10', 'TB', 'Budi', 1000, '${id.owner}', 'Owner', '{}', '${P1}/belanja/${ID(1)}/nota.jpg')`,
      `insert into desain_proyek(id, proyek_id, path) values ('${ID(6)}', '${P1}', '${P1}/desain/d.png')`,
      `insert into dokumen_proyek(id, proyek_id, judul, path) values ('${ID(7)}', '${P1}', 'Kontrak', '${P1}/dokumen/k.pdf')`,
      `insert into pekerjaan(id, proyek_id, nama, pic_id) values ('${ID(3)}', '${P1}', 'Cat', '${id.kasir2}')`,
      `insert into foto_progres(id, pekerjaan_id, path, status, diunggah_oleh) values ('${ID(8)}', '${ID(3)}', '${P1}/${ID(3)}/progres-ok.jpg', 'disetujui', '${id.kasir2}'), ('${ID(9)}', '${ID(3)}', '${P1}/${ID(3)}/progres-tunggu.jpg', 'menunggu', '${id.kasir2}')`,
    ];
    const pgFx = ["set session_replication_role = replica", ...objek.map(([b, n, t]) => `insert into storage.objects(bucket_id, name, created_at) values ('${b}', '${n}', '${t}+00')`), ...data.map((s) => s), "set session_replication_role = origin"];
    const myFx = async (c: PoolConnection) => {
      for (const [b, n, t] of objek) await c.query("INSERT INTO storage__objects (bucket_id, name, created_at) VALUES (?, ?, ?)", [b, n, t]);
      for (const s of data) await c.query(s);
    };
    const siapa = ["owner", "adminpusat", "finance", "hrd", "gudang", "spv", "kasir1", "kasir2", "barista1", "manajer", "mitra", "marketing", "tablet", "anon"];
    const kasus: Kasus[] = [];
    for (const s of siapa) {
      for (const [b, n] of objek) { kasus.push({ siapa: s, aksi: "baca", b, n }, { siapa: s, aksi: "hapus", b, n }, { siapa: s, aksi: "ganti", b, n }); }
      for (const [b, n] of [
        ["absensi", `${id[s] ?? "x"}/baru.jpg`], ["absensi", `${id.kasir1}/lain.jpg`], ["absensi", "tanpa-folder.jpg"],
        ["proyek", `${P1}/belanja/${ID(10)}/n.jpg`], ["proyek", `${ID(99)}/belanja/${ID(10)}/n.jpg`], ["proyek", `${P1}/desain/baru.png`], ["proyek", `${P1}/dokumen/baru.pdf`], ["proyek", `${P1}/${ID(3)}/baru.jpg`],
        ["profil", `${id[s] ?? "x"}/baru.jpg`], ["profil", `${id.kasir1}/baru.jpg`], ["profil", `${id.owner}/baru.jpg`],
        ["dokumen-gudang", `logo/${ID(11)}.png`], ["dokumen-gudang", "logo/salah.png"],
        ["laporan-bukti-bayar", `${LAP}/${id[s] ?? "x"}/b.pdf`], ["laporan-bukti-bayar", `${ID(99)}/${id[s] ?? "x"}/b.pdf`],
        ["menu", "baru.jpg"], ["qris", "baru.png"],
        ["operasional-bukti", `setoran/${o1}/${id[s] ?? "x"}/b.jpg`], ["operasional-bukti", `kiriman/${o2}/${id[s] ?? "x"}/b.jpg`], ["operasional-bukti", `lain/${o1}/${id[s] ?? "x"}/b.jpg`],
        ["snap-sandbox-bukti", `${id[s] ?? "x"}/b.pdf`], ["subsidi-bukti", `${id[s] ?? "x"}/b.pdf`],
        ["stok-outlet-bukti", `${o1}/${id[s] ?? "x"}/${ID(12)}.jpg`], ["stok-outlet-bukti", `${o2}/${id[s] ?? "x"}/${ID(12)}.jpg`], ["stok-outlet-bukti", `${o1}/${id[s] ?? "x"}/x.gif`],
        ["tidak-ada", "x.jpg"],
      ]) kasus.push({ siapa: s, aksi: "unggah", b, n });
    }
    // ---- PG: satu transaksi, tiap kasus dalam savepoint ----
    const esc = (x: string) => x.replace(/'/g, "''");
    const baris = ["\\set ON_ERROR_STOP 0", "begin;", ...pgFx.map((x) => `${x};`)];
    kasus.forEach((c, i) => {
      const uid = c.siapa === "anon" ? null : id[c.siapa];
      const klaim = uid ? JSON.stringify({ sub: uid, role: "authenticated" }) : "";
      const w = `bucket_id = '${esc(c.b)}' and name = '${esc(c.n)}'`;
      const stmt = c.aksi === "baca" ? `select '@@${i}:' || count(*) from storage.objects where ${w};`
        : c.aksi === "unggah" ? `insert into storage.objects(bucket_id, name) values ('${esc(c.b)}', '${esc(c.n)}'); select '@@${i}:1';`
        : c.aksi === "ganti" ? `with x as (update storage.objects set metadata = '{}' where ${w} returning 1) select '@@${i}:' || count(*) from x;`
        : `with x as (delete from storage.objects where ${w} returning 1) select '@@${i}:' || count(*) from x;`;
      baris.push("savepoint s;", "set local storage.allow_delete_query = 'true';", `select set_config('request.jwt.claims', '${klaim}', true), set_config('request.jwt.claim.sub', '${uid ?? ""}', true) \\g /dev/null`,
        `set local role ${uid ? "authenticated" : "anon"};`, stmt, "rollback to savepoint s;");
    });
    baris.push("rollback;");
    const r = spawnSync(PG[0], [...PG.slice(1), "-At"], { input: baris.join("\n"), encoding: "utf8", maxBuffer: 1 << 28 });
    const hasilPg = new Map<number, boolean>();
    for (const l of r.stdout.split("\n")) { const m = l.match(/^@@(\d+):(\d+)$/); if (m) hasilPg.set(Number(m[1]), Number(m[2]) > 0); }
    expect(hasilPg.size, (r.stderr ?? "").split("\n").filter((x) => !/row-level security|violates|aborted/.test(x)).slice(0, 5).join("\n")).toBeGreaterThan(kasus.length / 4);
    // ---- MySQL ----
    const beda: string[] = [];
    let dibanding = 0, boleh = 0;
    await db.denganPengguna(null, async (c) => {
      await c.beginTransaction();
      try {
        await myFx(c);
        for (const [i, cs] of kasus.entries()) {
          const uid = cs.siapa === "anon" ? null : id[cs.siapa];
          const o = (await c.query("SELECT created_at FROM storage__objects WHERE bucket_id = ? AND name = ?", [cs.b, cs.n]))[0] as { created_at: Date }[];
          if (cs.aksi !== "unggah" && !o.length) continue;
          if (cs.aksi === "unggah" && o.length) continue;
          await c.query("SET @uid = ?", [uid]);
          const my = await K.izinBerkas({ c, uid }, cs.aksi, { bucket_id: cs.b, name: cs.n, created_at: o[0]?.created_at ?? null });
          const pg = hasilPg.get(i) ?? false;
          dibanding++; if (pg) boleh++;
          if (my !== pg) beda.push(`${cs.siapa} ${cs.aksi} ${cs.b}/${cs.n}: PG=${pg} MySQL=${my}`);
        }
      } finally { await c.rollback(); }
    });
    expect(beda.slice(0, 20)).toEqual([]);
    console.log(`kasus dibanding ${dibanding}, diizinkan ${boleh}`);
    expect(dibanding).toBeGreaterThan(600);
    expect(boleh).toBeGreaterThan(100);
  });

  it("operasi unggah/unduh/hapus/tautan", { timeout: T }, async () => {
    const { id } = u;
    const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
    await db.denganPengguna(id.kasir1, async (c) => {
      await c.beginTransaction();
      try {
        const k = { c, uid: id.kasir1 };
        const nama = `${id.kasir1}/uji-${Date.now()}.png`;
        await B.unggah(k, "profil", nama, png, "image/png");
        await expect(B.unggah(k, "profil", nama, png, "image/png")).rejects.toThrow("already exists");
        await expect(B.unggah(k, "profil", `${id.kasir2}/x.png`, png, "image/png")).rejects.toThrow("row-level security");
        await expect(B.unggah(k, "profil", `${id.kasir1}/x.gif`, png, "image/gif")).rejects.toThrow("mime type");
        await expect(B.unggah(k, "profil", `${id.kasir1}/../x.png`, png, "image/png")).rejects.toThrow("tidak valid");
        await expect(B.unggah(k, "profil", `${id.kasir1}/besar.png`, Buffer.alloc(3145729), "image/png")).rejects.toThrow("maximum");
        expect((await B.unduh(k, "profil", nama)).isi.equals(png)).toBe(true);
        const t = await B.urlBertanda(k, "profil", nama, 60);
        expect((await B.unduhDenganTanda({ c, uid: null }, t.token)).isi.equals(png)).toBe(true);
        expect(() => B.periksaTanda(t.token.slice(0, -2) + "xx", "baca")).toThrow("Invalid signature");
        expect(() => B.periksaTanda(t.token, "unggah")).toThrow("Invalid signature");
        const up = await B.urlUnggahBertanda(k, "profil", `${id.kasir1}/tanda.png`);
        await expect(B.unggahDenganTanda({ c, uid: id.kasir2 }, up.token, png, "image/png")).rejects.toThrow("Invalid signature");
        await B.unggahDenganTanda(k, up.token, png, "image/png");
        expect(await B.hapusBerkas({ c, uid: id.kasir2 }, "profil", [nama])).toEqual([]);
        // profil tanpa kebijakan DELETE: pemilik pun tidak bisa menghapus (sama seperti PG)
        expect(await B.hapusBerkas(k, "profil", [nama])).toEqual([]);
        expect(await B.hapusBerkas(k, "profil", [nama], { layanan: true })).toEqual([nama]);
        await expect(B.unduh(k, "profil", nama)).rejects.toThrow("not found");
        expect(B.urlPublik("menu", "a b.jpg")).toBe("/api/berkas/publik/menu/a%20b.jpg");
        expect(() => B.urlPublik("profil", "x.jpg")).toThrow("bukan publik");
      } finally { await c.rollback(); }
    });
  });
});
