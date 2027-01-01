// M5d: port fungsi layanan integrasi BNI & SNAP sandbox (dipanggil fungsi Edge matoer-bni / matoer-snap-sandbox
// dengan kunci service_role). Vault → rahasia_app (terenkripsi MATOER_KUNCI_RAHASIA). Tidak menandai transaksi POS lunas.
import { randomUUID } from "node:crypto";
import { GalatRpc, q, satu, type Konteks } from "./dasar";
import { keJsonPg } from "./umum";
import { boolPg } from "./cast-pg";
import { bacaRahasia, buatRahasia, ubahRahasia } from "../rahasia";

type Json = Record<string, unknown>;
const layanan = (k: Konteks, pesan: string) => { if (!k.layanan) throw new GalatRpc(pesan); };
const teks = (v: unknown) => (v == null ? null : typeof v === "string" ? v : JSON.stringify(v));
const kiri = (v: unknown, n: number) => { const s = teks(v); return s == null ? null : [...s].slice(0, n).join(""); };
const menitIni = () => { const d = new Date(); d.setUTCSeconds(0, 0); return d.toISOString().replace("T", " ").replace("Z", ""); };
const bolehJson = (v: unknown) => v != null && typeof v === "object" && !Array.isArray(v);
const oktet = (v: unknown) => Buffer.byteLength(JSON.stringify(v));

/** bni_inbound_config(p_id) */
export async function bniInboundConfig(k: Konteks, a: { p_id: string | null }) {
  layanan(k, "Forbidden");
  const r = await satu(k, `SELECT c.client_id, c.partner_id, c.api_secret_id, c.bank_public_key, c.active AND kf.aktif aktif, kf.private_secret_id, kf.public_key
    FROM bni_internal__snap_client c CROSS JOIN bni_internal__konfigurasi kf WHERE c.client_id = ? AND kf.id`, [a.p_id]);
  if (!r) return null;
  const apiSecret = await bacaRahasia(k.c, r.api_secret_id as string), priv = await bacaRahasia(k.c, r.private_secret_id as string);
  if (apiSecret == null || priv == null) return null; // JOIN vault.decrypted_secrets
  return { clientId: r.client_id, partnerId: r.partner_id, apiSecret, bankPublicKey: r.bank_public_key, active: Number(r.aktif) === 1, privateKey: priv, publicKey: r.public_key };
}

/** bni_gateway_batas(p_kunci, p_limit): pembatas laju per menit. */
export async function bniGatewayBatas(k: Konteks, a: { p_kunci: string | null; p_limit: number | null }) {
  layanan(k, "Tidak diizinkan");
  if ((a.p_kunci != null && [...a.p_kunci].length > 100) || (a.p_limit != null && (a.p_limit < 1 || a.p_limit > 1000))) return false;
  await k.c.query(`INSERT INTO bni_internal__batas (kunci, mulai, jumlah) VALUES (?, ?, 1)
    ON DUPLICATE KEY UPDATE jumlah = IF(mulai = VALUES(mulai), jumlah + 1, 1), mulai = VALUES(mulai)`, [a.p_kunci, menitIni()]);
  const n = Number((await satu(k, "SELECT jumlah FROM bni_internal__batas WHERE kunci = ?", [a.p_kunci]))!.jumlah);
  return a.p_limit == null ? null : n <= a.p_limit;
}

/** bni_inbound_receive(p_client, p_external, p_hash, p_payload) */
export async function bniInboundReceive(k: Konteks, a: { p_client: string | null; p_external: string | null; p_hash: string | null; p_payload: unknown }) {
  layanan(k, "Forbidden");
  if (!(await satu(k, "SELECT 1 FROM bni_internal__snap_client c CROSS JOIN bni_internal__konfigurasi kf WHERE c.client_id = ? AND c.active AND kf.aktif AND kf.id", [a.p_client]))) throw new GalatRpc("Client unavailable");
  if (!/^[a-f0-9]{64}$/.test(a.p_hash ?? "") || !/^[A-Za-z0-9_-]{1,36}$/.test(a.p_external ?? "") || oktet(a.p_payload) > 16384 || !bolehJson(a.p_payload)) throw new GalatRpc("Invalid request");
  const [r] = await k.c.query("INSERT IGNORE INTO bni_internal__snap_inbox (client_id, external_id, body_hash, payload) VALUES (?, ?, ?, ?)", [a.p_client, a.p_external, a.p_hash, JSON.stringify(a.p_payload)]) as unknown as [{ affectedRows: number }];
  if (r.affectedRows) return "received";
  const lama = await satu(k, "SELECT body_hash FROM bni_internal__snap_inbox WHERE client_id = ? AND external_id = ?", [a.p_client, a.p_external]);
  return lama?.body_hash === a.p_hash ? "duplicate" : "conflict";
}

/** bni_gateway_konfigurasi() */
export async function bniGatewayKonfigurasi(k: Konteks) {
  layanan(k, "Tidak diizinkan");
  const r = await satu(k, "SELECT client_id, client_secret_id, private_secret_id, public_key, aktif FROM bni_internal__konfigurasi WHERE id");
  if (!r) return null;
  const cs = await bacaRahasia(k.c, r.client_secret_id as string), pk = await bacaRahasia(k.c, r.private_secret_id as string);
  if (cs == null || pk == null) return null;
  return { clientId: r.client_id, clientSecret: cs, privateKey: pk, publicKey: r.public_key, active: Number(r.aktif) === 1 };
}

/** bni_gateway_terima(p_client, p_event, p_kode, p_ref, p_hash, p_payload, p_test) — hanya inbox, bukan pelunasan POS. */
export async function bniGatewayTerima(k: Konteks, a: { p_client: string | null; p_event: string | null; p_kode: string | null; p_ref: string | null; p_hash: string | null; p_payload: unknown; p_test: boolean | null }) {
  layanan(k, "Tidak diizinkan");
  if (!(await satu(k, "SELECT 1 FROM bni_internal__konfigurasi WHERE client_id = ? AND aktif", [a.p_client]))) throw new GalatRpc("Client tidak aktif");
  const pj = (s: string | null) => (s == null ? null : [...s].length);
  const e = pj(a.p_event), r = pj(a.p_ref);
  if ((e != null && (e < 1 || e > 120)) || (r != null && (r < 1 || r > 120)) || (a.p_hash != null && !/^[a-f0-9]{64}$/.test(a.p_hash)) || (a.p_payload != null && oktet(a.p_payload) > 16384)) throw new GalatRpc("Payload tidak valid");
  const o = (await satu(k, "SELECT outlet_id FROM bni_internal__outlet WHERE kode = ?", [a.p_kode]))?.outlet_id;
  if (o == null) throw new GalatRpc("Outlet tidak terdaftar");
  const [ins] = await k.c.query("INSERT IGNORE INTO bni_internal__notifikasi (client_id, event_id, outlet_id, reference_no, body_hash, payload, is_test) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [a.p_client, a.p_event, o, a.p_ref, a.p_hash, a.p_payload == null ? null : JSON.stringify(a.p_payload), a.p_test == null ? null : a.p_test ? 1 : 0]) as unknown as [{ affectedRows: number }];
  if (ins.affectedRows) return "received";
  const lama = (await satu(k, "SELECT body_hash FROM bni_internal__notifikasi WHERE client_id = ? AND event_id = ?", [a.p_client, a.p_event]))?.body_hash;
  return lama !== a.p_hash ? "conflict" : "duplicate";
}

/** snap_sandbox_service(p_action, p_data) = snap_sandbox_internal.service */
export async function snapSandboxService(k: Konteks, a: { p_action: string | null; p_data: Json | null }) {
  layanan(k, "Server only");
  const d = (a.p_data ?? {}) as Json, s = (x: string) => (d[x] == null ? null : teks(d[x]));
  if (a.p_action === "config") {
    const c = await satu(k, "SELECT * FROM snap_sandbox_internal__config WHERE id");
    if (!c) return null;
    const rahasia = await bacaRahasia(k.c, c.secrets_id as string);
    if (rahasia == null) return null; // jsonb NULL || objek = NULL
    return { ...JSON.parse(rahasia), clientId: c.client_id, aktif: c.aktif == null ? null : Number(c.aktif) === 1, receiverPublic: c.public_pem };
  }
  if (a.p_action === "limit") {
    const kunci = kiri(s("key"), 100);
    await k.c.query(`INSERT INTO snap_sandbox_internal__batas (kunci, menit, jumlah) VALUES (?, ?, 1)
      ON DUPLICATE KEY UPDATE jumlah = IF(menit = VALUES(menit), jumlah + 1, 1), menit = VALUES(menit)`, [kunci, menitIni()]);
    return Number((await satu(k, "SELECT jumlah FROM snap_sandbox_internal__batas WHERE kunci = ?", [kunci]))!.jumlah) <= 120;
  }
  if (a.p_action === "intent") { await k.c.query("INSERT INTO snap_sandbox_internal__intent (ref, amount) VALUES (?, ?)", [s("ref"), s("amount")]); return {}; }
  if (a.p_action === "receive") {
    // pg_advisory_xact_lock(ref) → kunci baris intent (FOR UPDATE); external_id unik dijaga PRIMARY KEY inbox.
    const i = await satu(k, "SELECT * FROM snap_sandbox_internal__intent WHERE ref = ? FOR UPDATE", [s("ref")]);
    if (!i) return "not_found";
    if (i.amount !== s("amount")) return "amount_mismatch";
    const lama = await satu(k, "SELECT hash FROM snap_sandbox_internal__inbox WHERE external_id = ?", [s("external")]);
    if (lama) return lama.hash === s("hash") ? "duplicate" : "conflict";
    if (i.status === "00" && s("status") !== "00") return "conflict";
    await k.c.query("INSERT INTO snap_sandbox_internal__inbox (external_id, ref, hash, status, amount) VALUES (?, ?, ?, ?, ?)", [s("external"), i.ref, s("hash"), s("status"), i.amount]);
    await k.c.query("UPDATE snap_sandbox_internal__intent SET status = ? WHERE ref = ?", [s("status"), i.ref]);
    return "received";
  }
  throw new GalatRpc("Unknown action");
}

/** snap_sandbox_internal.boleh_admin() */
const bolehAdmin = async (k: Konteks) => k.uid != null && Boolean(await satu(k, "SELECT 1 FROM pengguna u JOIN penugasan p ON p.pengguna_id = u.id WHERE u.id = ? AND u.status = 'aktif' AND p.peran IN ('owner','admin_pusat','finance') LIMIT 1", [k.uid]));
const JWT = /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;

/** snap_sandbox_admin(p_action, p_data) = snap_sandbox_internal.admin (dipanggil dengan sesi admin). */
export async function snapSandboxAdmin(k: Konteks, a: { p_action: string | null; p_data: Json | null }) {
  if (!(await bolehAdmin(k))) throw new GalatRpc("Hanya Owner, Admin Pusat atau Finance aktif");
  const d = (a.p_data ?? {}) as Json, s = (x: string) => (d[x] == null ? null : teks(d[x]));
  if (a.p_data != null && oktet(a.p_data) > 32768) throw new GalatRpc("Data terlalu besar");
  const log = (aksi: string, nilai: Json) => k.c.query("INSERT INTO log_aktivitas (pengguna_id, aksi, entitas, entitas_id, nilai_baru) VALUES (?, ?, 'integrasi', 'sandbox', ?)", [k.uid, aksi, JSON.stringify(nilai)]);
  if (a.p_action === "save") {
    const c = await satu(k, "SELECT * FROM snap_sandbox_internal__config WHERE id FOR UPDATE");
    const x = s("clientId")?.trim() ?? null;
    if (x == null || !/^[A-Za-z0-9._-]{3,100}$/.test(x)) throw new GalatRpc("Client ID tidak valid");
    const pj = (n: string) => [...(s(n) ?? "")].length;
    if (!c) {
      if (pj("clientSecret") < 10 || pj("privateRef") < 10 || pj("receiverPrivate") < 500 || pj("jwtSecret") < 32) throw new GalatRpc("Lengkapi kredensial sandbox");
      const isi = { clientSecret: s("clientSecret"), privateRef: s("privateRef"), publicRef: s("publicRef"), receiverPrivate: s("receiverPrivate"), jwtSecret: s("jwtSecret") };
      const id = await buatRahasia(k.c, JSON.stringify(isi), `matoer-snap-sandbox-${randomUUID()}`);
      await k.c.query("INSERT INTO snap_sandbox_internal__config (id, client_id, secrets_id, public_pem, aktif) VALUES (1, ?, ?, ?, 0)", [x, id, s("receiverPublic")]);
    } else {
      if (c.client_id !== x && ((s("clientSecret") ?? "") === "" || (s("privateRef") ?? "") === "")) throw new GalatRpc("Client ID berubah, isi ulang secret dan private key ASPI");
      const lama = JSON.parse((await bacaRahasia(k.c, c.secrets_id as string)) ?? "null") as Json | null;
      let isi = lama;
      for (const f of ["clientSecret", "privateRef", "publicRef"]) if ((s(f) ?? "") !== "" && isi) isi = { ...isi, [f]: s(f) };
      await ubahRahasia(k.c, c.secrets_id as string, JSON.stringify(isi));
      await k.c.query("UPDATE snap_sandbox_internal__config SET client_id = ?, aktif = 0, diubah_at = UTC_TIMESTAMP(6) WHERE id", [x]);
    }
    await log("snap_sandbox_simpan", { configured: true });
  } else if (a.p_action === "toggle") {
    const v = boolPg(d.aktif);
    const [r] = await k.c.query("UPDATE snap_sandbox_internal__config SET aktif = ?, diubah_at = UTC_TIMESTAMP(6) WHERE id", [v == null ? null : v ? 1 : 0]) as unknown as [{ affectedRows: number }];
    if (!r.affectedRows) throw new GalatRpc("Simpan konfigurasi terlebih dahulu");
    await log("snap_sandbox_aktif", { aktif: v });
  } else if (a.p_action === "result") {
    const n = d.nomor == null ? null : Number(s("nomor")!.trim());
    if (n != null && (!/^\s*[+-]?\d+\s*$/.test(s("nomor")!))) throw new GalatRpc(`invalid input syntax for type integer: "${s("nomor")}"`);
    if ((n != null && (n < 1 || n > 10)) || (s("status") != null && !["dicoba", "sesuai", "tidak_sesuai"].includes(s("status")!))) throw new GalatRpc("Hasil pengujian tidak valid");
    const x = s("buktiPath") === "" ? null : s("buktiPath");
    if (x != null && (!x.startsWith(`${k.uid}/`) || !(await satu(k, "SELECT 1 FROM storage__objects WHERE bucket_id = 'snap-sandbox-bukti' AND BINARY name = ?", [x])))) throw new GalatRpc("Bukti tidak ditemukan atau bukan milik akun ini");
    const resp = bolehJson(d.respons) ? (d.respons as Json) : {};
    if (s("status") === "sesuai" && x == null && !("responseCode" in resp)) throw new GalatRpc("Lampirkan bukti atau kode respons");
    let bersih: Json = {};
    for (const key of ["responseCode", "responseMessage", "referenceNo", "partnerReferenceNo", "originalReferenceNo", "originalPartnerReferenceNo", "latestTransactionStatus", "transactionStatusDesc"])
      if (typeof resp[key] === "string") bersih[key] = [...(resp[key] as string)].slice(0, 200).join("");
    let catatan = [...(s("catatan") ?? "")].slice(0, 2000).join("").replace(JWT, "[token ditutup]");
    const c = await satu(k, "SELECT secrets_id FROM snap_sandbox_internal__config WHERE id");
    const rahasia = c ? JSON.parse((await bacaRahasia(k.c, c.secrets_id as string)) ?? "null") as Json | null : null;
    if (rahasia) for (const key of ["clientSecret", "privateRef", "receiverPrivate", "jwtSecret"]) {
      const v = rahasia[key] == null ? "" : typeof rahasia[key] === "string" ? (rahasia[key] as string) : JSON.stringify(rahasia[key]);
      if (key in rahasia && v.length > 0) {
        catatan = catatan.split(v).join("[rahasia ditutup]");
        for (const f of Object.keys(bersih)) bersih[f] = String(bersih[f]).split(v).join("[rahasia ditutup]");
      }
    }
    bersih = JSON.parse(JSON.stringify(bersih).replace(JWT, "[token ditutup]"));
    await k.c.query("INSERT INTO snap_sandbox_internal__hasil (id, nomor, status, catatan, respons, bukti_path, dibuat_oleh) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [randomUUID(), n, s("status"), catatan, JSON.stringify(bersih), x, k.uid]);
  } else if (a.p_action !== "status") throw new GalatRpc("Aksi tidak dikenal");
  const c = await satu(k, "SELECT * FROM snap_sandbox_internal__config WHERE id");
  const hasil = (await q(k, "SELECT id, nomor, status, catatan, respons, bukti_path, created_at FROM snap_sandbox_internal__hasil ORDER BY created_at DESC, id DESC LIMIT 100"))
    .map((r) => keJsonPg("snap_sandbox_internal__hasil", r));
  const inbox = (await q(k, "SELECT external_id, ref, status, amount, created_at FROM snap_sandbox_internal__inbox ORDER BY created_at DESC LIMIT 30"))
    .map((r) => keJsonPg("snap_sandbox_internal__inbox", r));
  return { configured: c != null, clientId: c?.client_id ?? null, aktif: c ? Number(c.aktif) === 1 : false, publicKey: c?.public_pem ?? null, hasil, inbox };
}

/** snap_bni_oauth_service(p_action, p_data) */
export async function snapBniOauthService(k: Konteks, a: { p_action: string | null; p_data: Json | null }) {
  layanan(k, "Server only");
  const d = (a.p_data ?? {}) as Json, s = (x: string) => (d[x] == null ? null : teks(d[x]));
  if (a.p_action === "simpan") {
    if (!/^[A-Za-z0-9._-]{3,100}$/.test(s("client_id") ?? "")) throw new GalatRpc("Client ID tidak valid");
    const pj = [...(s("secret") ?? "")].length;
    if (pj < 8 || pj > 500) throw new GalatRpc("Client Secret tidak valid");
    const o = await satu(k, "SELECT * FROM snap_sandbox_internal__bni_oauth WHERE id FOR UPDATE");
    let sid: string;
    if (!o) sid = await buatRahasia(k.c, s("secret")!, `matoer-bni-oauth-secret-${randomUUID()}`, "Client Secret OAuth BNI Direct API (sandbox)");
    else { sid = o.secret_id as string; await ubahRahasia(k.c, sid, s("secret")!); }
    const oleh = s("oleh") === "" ? null : s("oleh");
    await k.c.query(`INSERT INTO snap_sandbox_internal__bni_oauth (id, client_id, secret_id, diubah_at, diubah_oleh) VALUES (1, ?, ?, UTC_TIMESTAMP(6), ?)
      ON DUPLICATE KEY UPDATE client_id = VALUES(client_id), diubah_at = UTC_TIMESTAMP(6), diubah_oleh = VALUES(diubah_oleh)`, [s("client_id"), sid, oleh]);
    await k.c.query("INSERT INTO log_aktivitas (pengguna_id, aksi, entitas, entitas_id, nilai_baru) VALUES (?, 'simpan_oauth_bni', 'snap_sandbox', 'bni_oauth', ?)", [oleh, JSON.stringify({ client_id: s("client_id") })]);
    return { ok: true };
  }
  if (a.p_action === "ambil") {
    const o = await satu(k, "SELECT * FROM snap_sandbox_internal__bni_oauth WHERE id");
    if (!o) throw new GalatRpc("Client Secret BNI belum disimpan");
    return { client_id: o.client_id, secret: await bacaRahasia(k.c, o.secret_id as string) };
  }
  throw new GalatRpc("Aksi tidak dikenal");
}

/** snap_bni_notif_service(p_data): inbox uji notifikasi BNI (maks 200 terbaru, tanpa data pribadi). */
export async function snapBniNotifService(k: Konteks, a: { p_data: Json | null }) {
  layanan(k, "Server only");
  const d = (a.p_data ?? {}) as Json;
  const hl = boolPg(d.header_lengkap) ?? false;
  await k.c.query(`INSERT INTO snap_sandbox_internal__bni_notif (external_id, reference_no, partner_reference_no, status, status_desc, amount, bill_number, header_lengkap, body_hash)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [kiri(d.external_id, 64), kiri(d.reference_no, 120), kiri(d.partner_reference_no, 120), kiri(d.status, 10), kiri(d.status_desc, 120), kiri(d.amount, 30), kiri(d.bill_number, 64), hl ? 1 : 0, kiri(d.body_hash, 64)]);
  await k.c.query("DELETE FROM snap_sandbox_internal__bni_notif WHERE id NOT IN (SELECT id FROM (SELECT id FROM snap_sandbox_internal__bni_notif ORDER BY id DESC LIMIT 200) x)");
  return { ok: true };
}
