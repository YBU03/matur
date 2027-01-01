// Uji pembanding M5d-3: fungsi layanan integrasi BNI & SNAP sandbox (pengganti panggilan dari fungsi Edge).
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { lit, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 600000;
const SID = "788fa051-2edd-435c-82fe-11fd3e6b35ee";
const RAHASIA = JSON.stringify({ clientSecret: "rahasia-klien-123", privateRef: "kunci-privat-ref", receiverPrivate: "x".repeat(20), jwtSecret: "j".repeat(40) });
const H1 = "a".repeat(64), H2 = "b".repeat(64);

function fixture(sql: string[]) {
  const my = (s: string) => s.replace(/(?<!:)\btrue\b/g, "1").replace(/(?<!:)\bfalse\b/g, "0").replace(/(bni_internal|snap_sandbox_internal)\./g, "$1__");
  return async (RH: typeof import("../rahasia")) => ({
    pg: ["set session_replication_role = replica", `select vault.update_secret('${SID}', ${lit(RAHASIA)})`, ...sql, "set session_replication_role = origin"].join(";\n"),
    my: async (c: PoolConnection) => {
      const id = await RH.buatRahasia(c, RAHASIA, "uji");
      await c.query("UPDATE rahasia_app SET id = ?, nama = 'retensi_foto_absen_secret' WHERE id = ?", [SID, id]);
      for (const s of sql.map(my)) await c.query(s);
    },
  });
}

d("M5d-3: integrasi BNI & SNAP (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  const RH = await import("../rahasia");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const rpc = (nama: string, args: Record<string, unknown>, cast: Record<string, string> = {}) => [
    `select ${nama}(${Object.entries(args).map(([kk, v]) => `${kk} => ${lit(v)}${cast[kk] ? `::${cast[kk]}` : ""}`).join(", ")})`,
    (k: Konteks) => R.panggilRpc(k, nama, args)] as const;
  const ABAI = ["bni_internal__batas.mulai", "snap_sandbox_internal__batas.menit"];

  it("gateway BNI: konfigurasi, batas, terima", { timeout: T }, async () => {
    const { banding } = u;
    const fx = await fixture([
      `update bni_internal.konfigurasi set aktif = true`,
      `insert into bni_internal.notifikasi(client_id, event_id, outlet_id, reference_no, body_hash, payload, is_test) values ('uji client_id 0', 'EV-LAMA', '51298699-6646-46a0-b2c8-c2fd432a5d13', 'R1', '${H1}', '{}', false)`,
    ])(RH);
    const o = { pg: fx.pg, my: fx.my, abaikan: ABAI };
    let [p, m] = rpc("bni_gateway_konfigurasi", {});
    await banding("konfigurasi", "layanan", p, m, { ...o, harusOk: true });
    await banding("konfigurasi bukan service", "owner", p, m, o);
    [p, m] = rpc("bni_gateway_batas", { p_kunci: "ip:1", p_limit: 5 });
    await banding("batas", "layanan", p, m, { ...o, harusOk: true });
    [p, m] = rpc("bni_gateway_batas", { p_kunci: "ip:1", p_limit: 5000 });
    await banding("batas limit salah", "layanan", p, m, o);
    const terima = (ev: string, kode: string, hash: string, payload: unknown = { a: 1 }) => rpc("bni_gateway_terima",
      { p_client: "uji client_id 0", p_event: ev, p_kode: kode, p_ref: "REF-1", p_hash: hash, p_payload: payload, p_test: true }, { p_payload: "jsonb" });
    for (const [nama, args] of [["terima baru", terima("EV-BARU", "KOMINOT", H1)], ["terima duplikat", terima("EV-LAMA", "KOMINOT", H1)],
      ["terima konflik", terima("EV-LAMA", "UHB", H2)], ["outlet tak dikenal", terima("EV-X", "NGAWUR", H1)], ["hash salah", terima("EV-Y", "UHB", "zz")]] as const)
      await banding(nama, "layanan", args[0], args[1], o);
  });

  it("inbound SNAP BNI: config & receive", { timeout: T }, async () => {
    const { banding } = u;
    const fx = await fixture([
      `update bni_internal.konfigurasi set aktif = true`,
      `insert into bni_internal.snap_client(client_id, partner_id, api_secret_id, bank_public_key, active) values ('CL-1', 'CL-1', '${SID}', '-----BEGIN PUBLIC KEY-----UJI', true)`,
      `insert into bni_internal.snap_inbox(client_id, external_id, body_hash, payload) values ('CL-1', 'EXT-LAMA', '${H1}', '{}')`,
    ])(RH);
    const o = { pg: fx.pg, my: fx.my, abaikan: ABAI };
    let [p, m] = rpc("bni_inbound_config", { p_id: "CL-1" });
    await banding("inbound config", "layanan", p, m, { ...o, harusOk: true });
    [p, m] = rpc("bni_inbound_config", { p_id: "TIDAK-ADA" });
    await banding("inbound config kosong", "layanan", p, m, o);
    for (const [nama, ext, h, pl] of [["inbound baru", "EXT-BARU", H1, { x: 1 }], ["inbound duplikat", "EXT-LAMA", H1, { y: 1 }], ["inbound konflik", "EXT-LAMA", H2, {}], ["inbound bukan objek", "EXT-Z", H1, [1]]] as const) {
      [p, m] = rpc("bni_inbound_receive", { p_client: "CL-1", p_external: ext, p_hash: h, p_payload: pl }, { p_payload: "jsonb" });
      await banding(nama, "layanan", p, m, o);
    }
  });

  it("SNAP sandbox: service, admin, oauth, notif", { timeout: T }, async () => {
    const { banding, id } = u;
    const fx = await fixture([`insert into snap_sandbox_internal.intent(ref, amount, status) values ('REF-A', '10000.00', 'pending'), ('REF-B', '5000.00', '00')`,
      `insert into snap_sandbox_internal.inbox(external_id, ref, hash, status, amount, created_at) values ('E-LAMA', 'REF-B', '${H1}', '00', '5000.00', '2026-12-01 01:00:00')`])(RH);
    const o = { pg: fx.pg, my: fx.my, abaikan: ABAI };
    const svc = (aksi: string, data: unknown) => rpc("snap_sandbox_service", { p_action: aksi, p_data: data }, { p_data: "jsonb" });
    const kasus: [string, string, unknown][] = [["config", "config", {}], ["limit", "limit", { key: "ip:9" }], ["intent", "intent", { ref: "REF-C", amount: "1.00" }],
      ["receive baru", "receive", { ref: "REF-A", amount: "10000.00", external: "E-1", hash: H1, status: "00" }],
      ["receive beda nominal", "receive", { ref: "REF-A", amount: "1.00", external: "E-2", hash: H1, status: "00" }],
      ["receive tak ada", "receive", { ref: "REF-X", amount: "1.00", external: "E-3", hash: H1, status: "00" }],
      ["receive duplikat", "receive", { ref: "REF-B", amount: "5000.00", external: "E-LAMA", hash: H1, status: "00" }],
      ["receive turun status", "receive", { ref: "REF-B", amount: "5000.00", external: "E-4", hash: H1, status: "06" }],
      ["aksi ngawur", "ngawur", {}]];
    for (const [nama, aksi, data] of kasus) { const [p, m] = svc(aksi, data); await banding(nama, "layanan", p, m, o); }
    const adm = (aksi: string, data: unknown) => rpc("snap_sandbox_admin", { p_action: aksi, p_data: data }, { p_data: "jsonb" });
    let [p, m] = adm("status", {});
    await banding("admin status", "finance", p, m, { ...o, harusOk: true });
    await banding("admin ditolak kasir", "kasir1", p, m, o);
    [p, m] = adm("toggle", { aktif: "t" });
    await banding("admin toggle", "owner", p, m, { ...o, harusOk: true });
    [p, m] = adm("result", { nomor: 3, status: "sesuai", catatan: "token eyJabc.def.ghi dan rahasia-klien-123", respons: { responseCode: "2004700", responseMessage: "ok rahasia-klien-123", lain: "buang", angka: 5 } });
    await banding("admin result (disamarkan)", "finance", p, m, { ...o, harusOk: true, abaikan: [...ABAI, "snap_sandbox_internal__hasil.id", "snap_sandbox_internal__hasil.created_at"], hasil: (h) => (h && typeof h === "object" ? { ...(h as object), hasil: ((h as { hasil: Record<string, unknown>[] }).hasil ?? []).map(({ id: _i, created_at: _c, ...r }) => r) } : h) });
    [p, m] = adm("result", { nomor: 11, status: "sesuai" });
    await banding("admin result nomor salah", "finance", p, m, o);
    [p, m] = adm("result", { nomor: 2, status: "sesuai", buktiPath: `${id.kasir1}/x.png` });
    await banding("admin bukti bukan milik", "finance", p, m, o);
    [p, m] = adm("save", { clientId: "UJI-1", clientSecret: "baru-rahasia-99", privateRef: "privat-baru-99" });
    await banding("admin save (perbarui)", "owner", p, m, { ...o, harusOk: true });
    [p, m] = adm("save", { clientId: "ganti" });
    await banding("admin save ganti client tanpa secret", "owner", p, m, o);
    [p, m] = rpc("snap_bni_oauth_service", { p_action: "ambil", p_data: {} }, { p_data: "jsonb" });
    await banding("oauth ambil", "layanan", p, m, o);
    [p, m] = rpc("snap_bni_oauth_service", { p_action: "simpan", p_data: { client_id: "ab", secret: "12345678" } }, { p_data: "jsonb" });
    await banding("oauth client id salah", "layanan", p, m, o);
    [p, m] = rpc("snap_bni_notif_service", { p_data: { external_id: "X1", status: "00123456789", header_lengkap: "true", amount: 1500 } }, { p_data: "jsonb" });
    await banding("notif", "layanan", p, m, { ...o, harusOk: true, abaikan: [...ABAI, "snap_sandbox_internal__bni_notif.id", "snap_sandbox_internal__bni_notif.diterima_at"] });
  });
});
