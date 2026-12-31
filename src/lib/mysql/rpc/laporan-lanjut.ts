// M4d: port kelola_laporan_lanjut (laporan_lanjut_internal.simpan), peserta_meeting_laporan, kontak_mitra_laporan,
// simpan_rekening_mitra_laporan (rekening_mitra_internal.simpan_laporan).
import { GalatRpc, q, satu, hariIniWib, type Konteks } from "./dasar";
import { punyaPeran } from "./izin";
import { jsonbTeks, keJsonPg, kunci, urutNama } from "./umum";
import { keUtcMikro } from "./dasar";
import { numericPg, tanggalPg, teks, uuidPg } from "./cast-pg";
import { sisip, ubah } from "./tulis";
import { bolehLaporan, hakPembayaranLaporan } from "./kas";
import { samaJsonb } from "./laporan-mitra";
import { objekAda } from "./gudang";

type Json = Record<string, unknown>;
const objek = (v: unknown): v is Json => v != null && typeof v === "object" && !Array.isArray(v);
const jsonCol = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);
const trimPg = (s: string) => s.replace(/^ +| +$/g, "");
const panjang = (s: string) => [...s].length;
const kini = () => new Date().toISOString().replace("T", " ").replace("Z", "").padEnd(26, "0");
const pusatLap = async (k: Konteks) => k.uid != null && (await punyaPeran(k, ["owner", "admin_pusat", "finance"]));
const intPgTeks = (v: string | null) => { if (v == null) return null; if (!/^\s*[+-]?\d+\s*$/.test(v)) throw new GalatRpc(`invalid input syntax for type integer: "${v}"`); return Number(v); };
const BULAN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** laporan_lanjut_internal.peserta(l) */
async function pesertaLaporan(k: Konteks, l: string | null) {
  if (l == null || !(await bolehLaporan(k, l))) throw new GalatRpc("Laporan tidak dapat diakses");
  const o = (await satu(k, "SELECT outlet_id FROM laporan_bulanan WHERE id = ?", [l]))?.outlet_id ?? null;
  const r = await q(k, `SELECT u.id, u.nama FROM pengguna u WHERE u.status = 'aktif' AND EXISTS (SELECT 1 FROM penugasan t WHERE t.pengguna_id = u.id
    AND ((t.peran IN ('owner','admin_pusat','finance') AND (t.outlet_id IS NULL OR t.outlet_id = ?)) OR (t.peran = 'mitra' AND t.outlet_id = ?)))`, [o, o]);
  return r.sort((x, y) => (x.nama == null ? 1 : y.nama == null ? -1 : urutNama(x.nama, y.nama))).map((u) => ({ id: u.id, nama: u.nama }));
}
export const pesertaMeetingLaporan = (k: Konteks, a: { l: string | null }) => pesertaLaporan(k, a.l);

/** 'DD Mon YYYY HH24:MI' waktu WIB */
function formatWib(utcMikro: string) {
  const t = new Date(utcMikro.replace(" ", "T").slice(0, 19) + "Z").getTime() + 7 * 36e5;
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())} ${BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}
/** ((w at time zone WIB) + i bulan) at time zone WIB */
function tambahBulanWib(utcMikro: string, i: number) {
  if (i === 0) return utcMikro;
  const frac = utcMikro.slice(19);
  const lokal = new Date(new Date(utcMikro.replace(" ", "T").slice(0, 19) + "Z").getTime() + 7 * 36e5);
  const y = lokal.getUTCFullYear(), m = lokal.getUTCMonth() + i;
  const akhir = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const baru = Date.UTC(y, m, Math.min(lokal.getUTCDate(), akhir), lokal.getUTCHours(), lokal.getUTCMinutes(), lokal.getUTCSeconds()) - 7 * 36e5;
  return new Date(baru).toISOString().replace("T", " ").slice(0, 19) + frac;
}

/** kelola_laporan_lanjut(p) → laporan_lanjut_internal.simpan */
export async function kelolaLaporanLanjut(k: Konteks, a: { p: unknown }) {
  const p = a.p;
  const g = (kk: string) => (objek(p) ? p[kk] : undefined);
  const uid = k.uid;
  const l = uuidPg(g("laporan_id")), req = uuidPg(g("request_id")), act = teks(g("aksi"));
  const rt = teks(g("id")); const rid = rt == null || rt === "" ? null : uuidPg(rt);
  const pusat = await pusatLap(k);
  const alasan = trimPg(teks(g("alasan")) ?? "");
  if (uid == null || l == null || !(await bolehLaporan(k, l))) throw new GalatRpc("Laporan tidak dapat diakses");
  if (!pusat && !(await punyaPeran(k, ["mitra"]))) throw new GalatRpc("Tidak berwenang");
  if (req == null || panjang(alasan) < 3 || panjang(alasan) > 2000 || Buffer.byteLength(jsonbTeks(p)) > 60000) throw new GalatRpc("Isi alasan 3–2000 karakter dan identitas permintaan");
  await kunci(k, `laporan-perintah:${req}`);
  const prev = await satu(k, "SELECT * FROM laporan_lanjut_internal__perintah WHERE id = ?", [req]);
  if (prev) {
    if (prev.aktor !== uid || !samaJsonb(jsonCol(prev.payload), p)) throw new GalatRpc("ID permintaan sudah dipakai");
    return jsonCol(prev.hasil);
  }
  await q(k, "SELECT id FROM laporan_bulanan WHERE id = ? FOR UPDATE", [l]);
  const outlet = (await satu(k, "SELECT outlet_id FROM laporan_bulanan WHERE id = ?", [l]))?.outlet_id ?? null;
  const versiP = () => intPgTeks(teks(g("versi")));
  let hasil: Json;
  if (act === "bayar" || act === "batal_bayar") {
    if (!pusat) throw new GalatRpc("Pembayaran hanya dikelola Akunting/Pusat");
    let oldp: Json | null = null;
    if (rid != null) {
      oldp = (await satu(k, "SELECT * FROM laporan_bayar WHERE id = ? AND laporan_id = ? FOR UPDATE", [rid, l])) ?? null;
      if (!oldp || Number(oldp.versi) !== versiP() || oldp.status === "batal") throw new GalatRpc("Pembayaran berubah/sudah dibatalkan. Muat ulang");
    }
    let np: Json;
    if (act === "batal_bayar") {
      if (!oldp) throw new GalatRpc("Pembayaran tidak ditemukan");
      np = (await ubah(k, "laporan_bayar", "id = ?", [rid], (x) => ({ status: "batal", catatan: alasan, versi: Number(x.versi) + 1, updated_at: kini() })))[0];
    } else {
      const kunciP = teks(g("penerima_key"));
      const hak = ((await hakPembayaranLaporan(k, { l })) as Json[]).find((v) => v.key === kunciP) ?? null;
      if (hak == null || !samaJsonb(hak, g("hak_snapshot") ?? null) || (oldp && (oldp.penerima_key !== kunciP || !samaJsonb(jsonCol(oldp.hak_snapshot), hak))))
        throw new GalatRpc("Hak penerima berubah. Periksa laporan terlebih dahulu");
      const amt = numericPg(g("jumlah")); const adjN = numericPg(g("pembulatan")); const adj = adjN ?? 0;
      if (Math.abs(adj) > 1 || (amt != null && amt - adj <= 0)) throw new GalatRpc("Pembulatan maksimal Rp1 dan alokasi harus positif");
      const tg = tanggalPg(g("tanggal"));
      if (amt == null || amt <= 0 || amt > 1e12 || (tg != null && tg > hariIniWib()) || tg == null) throw new GalatRpc("Nominal/tanggal pembayaran tidak valid");
      const metode = teks(g("metode"));
      if (metode != null && !["tunai", "transfer"].includes(metode)) throw new GalatRpc("Metode pembayaran tidak valid");
      const bt = teks(g("bukti")); const bukti = bt == null || bt === "" ? null : bt;
      if (metode === "transfer" && bukti == null) throw new GalatRpc("Bukti transfer wajib diunggah");
      if (bukti != null && !(bukti.split("/")[0] === l && (await objekAda(k, "laporan-bukti-bayar", bukti)))) throw new GalatRpc("Bukti tidak sesuai laporan");
      const lain = await q(k, "SELECT hak_snapshot FROM laporan_bayar WHERE laporan_id = ? AND penerima_key = ? AND status = 'tercatat'", [l, kunciP]);
      if (lain.some((x) => !samaJsonb(jsonCol(x.hak_snapshot), hak))) throw new GalatRpc("Hak laporan berubah. Rekonsiliasi catatan pembayaran lama terlebih dahulu");
      const s = (await satu(k, `SELECT CAST(COALESCE(SUM(jumlah - pembulatan), 0) AS CHAR) paid, CAST(COALESCE(SUM(ABS(pembulatan)), 0) AS CHAR) adj FROM laporan_bayar
        WHERE laporan_id = ? AND penerima_key = ? AND status = 'tercatat' AND (? IS NULL OR id <> ?)`, [l, kunciP, rid, rid]))!;
      if (Number(s.adj) + Math.abs(adj) > 1) throw new GalatRpc("Total pembulatan per hak maksimal Rp1");
      if (Number(s.paid) + amt - adj > Number(hak.jumlah)) throw new GalatRpc("Pembayaran melebihi hak penerima");
      const jt = teks(g("jumlah"))!.trim(), at = adjN == null ? "0" : teks(g("pembulatan"))!.trim();
      if (rid == null) np = await sisip(k, "laporan_bayar", { laporan_id: l, penerima_key: kunciP, hak_snapshot: hak, jumlah: jt, pembulatan: at, tanggal: tg, metode, bukti, catatan: alasan, dibuat_oleh: uid });
      else np = (await ubah(k, "laporan_bayar", "id = ?", [rid], (x) => ({ jumlah: jt, pembulatan: at, tanggal: tg, metode, bukti, catatan: alasan, versi: Number(x.versi) + 1, updated_at: kini() })))[0];
    }
    await sisip(k, "laporan_bayar_riwayat", { bayar_id: np.id, laporan_id: l, sebelum: oldp ? keJsonPg("laporan_bayar", oldp) : null, sesudah: keJsonPg("laporan_bayar", np), alasan, aktor: uid });
    hasil = { id: np.id, ok: "Catatan pembayaran tersimpan" };
  } else if (act != null && ["meeting", "jadwal", "setuju", "batal_meeting", "notulen"].includes(act)) {
    let oldm: Json | null = null;
    const peserta = (m: Json) => (jsonCol(m.peserta) as string[] | null) ?? [];
    if (rid != null) {
      oldm = (await satu(k, "SELECT * FROM laporan_meeting WHERE id = ? AND laporan_id = ? FOR UPDATE", [rid, l])) ?? null;
      if (!oldm || Number(oldm.versi) !== versiP() || (!pusat && !peserta(oldm).includes(uid))) throw new GalatRpc("Meeting berubah/tidak dapat diakses");
    }
    let nm: Json | null = null;
    const nowM = kini();
    if ((act === "meeting" && rid == null) || (act === "jadwal" && oldm)) {
      if (oldm && ["selesai", "batal"].includes(String(oldm.status))) throw new GalatRpc("Meeting sudah selesai/dibatalkan");
      const wt = teks(g("waktu")); const w = wt == null ? null : keUtcMikro(wt);
      const dur = intPgTeks(teks(g("durasi")));
      const jenis = teks(g("jenis")), judul = teks(g("judul")), agenda = teks(g("agenda"));
      const okJenis = jenis != null && ["online", "tatap_muka"].includes(jenis);
      if (w == null || w <= nowM || dur == null || dur < 15 || dur > 480 || !okJenis || panjang(trimPg(judul ?? "")) < 3 || panjang(trimPg(judul ?? "")) > 160 || panjang(trimPg(agenda ?? "")) < 3 || panjang(trimPg(agenda ?? "")) > 4000)
        throw new GalatRpc("Periksa judul, agenda, waktu mendatang, jenis dan durasi");
      const lokasi = teks(g("lokasi")) ?? "";
      if (panjang(lokasi) > 1000 || (jenis === "online" && lokasi !== "" && !/^https:\/\/\S+$/.test(lokasi))) throw new GalatRpc("Tautan online harus HTTPS");
      const eligible = (await pesertaLaporan(k, l)).map((x) => String(x.id));
      const pp = g("peserta") ?? [];
      if (!Array.isArray(pp)) throw new GalatRpc(objek(pp) ? "cannot extract elements from an object" : "cannot extract elements from a scalar");
      const ps = [...new Set([...pp.map((v) => uuidPg(teks(v))!), uid])].sort();
      if (!ps.every((x) => eligible.includes(x)) || ps.length < 2) throw new GalatRpc("Pilih peserta yang berwenang pada outlet ini");
      if (!(await satu(k, "SELECT 1 FROM penugasan t WHERE t.pengguna_id IN (?) AND t.peran = 'mitra' AND t.outlet_id = ?", [ps, outlet]))
        || !(await satu(k, "SELECT 1 FROM penugasan t WHERE t.pengguna_id IN (?) AND t.peran IN ('finance','owner','admin_pusat')", [ps])))
        throw new GalatRpc("Meeting memerlukan Mitra dan Akunting/Pengelola");
      const cnt = act === "meeting" && pusat ? (intPgTeks(teks(g("ulang"))) ?? 1) : 1;
      if (cnt < 1 || cnt > 12) throw new GalatRpc("Jadwal bulanan maksimal 12 per pengajuan");
      const grp = (await satu(k, "SELECT UUID() u"))!.u as string;
      for (let i = 0; i < cnt; i++) {
        if (!oldm) nm = await sisip(k, "laporan_meeting", { laporan_id: l, judul: trimPg(judul!), agenda: trimPg(agenda!), jenis, waktu: tambahBulanWib(w, i), durasi: dur, lokasi: trimPg(lokasi),
          peserta: ps, diusulkan_oleh: uid, pengusul_pusat: pusat ? 1 : 0, status: "diajukan", grup: cnt > 1 ? grp : null });
        else nm = (await ubah(k, "laporan_meeting", "id = ?", [rid], (x) => ({ judul: trimPg(judul!), agenda: trimPg(agenda!), jenis, waktu: w, durasi: dur, lokasi: trimPg(lokasi), peserta: ps,
          diusulkan_oleh: uid, pengusul_pusat: pusat ? 1 : 0, status: "jadwal_pengganti", versi: Number(x.versi) + 1, updated_at: kini() })))[0];
        await sisip(k, "laporan_meeting_riwayat", { meeting_id: nm!.id, laporan_id: l, sebelum: oldm ? keJsonPg("laporan_meeting", oldm) : null, sesudah: keJsonPg("laporan_meeting", nm!), alasan, aktor: uid });
        for (const v of ps) if (v !== uid)
          await sisip(k, "notifikasi", { pengguna_id: v, judul: "Usulan meeting laporan", isi: `${nm!.judul} · ${formatWib(String(nm!.waktu))} WIB`, tautan: `/laporan/${l}/tindak-lanjut` });
      }
    } else {
      if (!oldm || ["selesai", "batal"].includes(String(oldm.status))) throw new GalatRpc("Meeting tidak dapat diubah");
      const pengusulPusat = Number(oldm.pengusul_pusat) === 1;
      if (act === "setuju") {
        if (pusat === pengusulPusat || !["diajukan", "jadwal_pengganti"].includes(String(oldm.status))) throw new GalatRpc("Persetujuan dilakukan pihak penerima usulan");
        if (String(oldm.waktu) <= nowM || trimPg(String(oldm.lokasi)) === "") throw new GalatRpc("Lengkapi waktu mendatang dan tautan/lokasi sebelum persetujuan");
        nm = (await ubah(k, "laporan_meeting", "id = ?", [rid], (x) => ({ status: "terjadwal", versi: Number(x.versi) + 1, updated_at: kini() })))[0];
      } else if (act === "batal_meeting") {
        nm = (await ubah(k, "laporan_meeting", "id = ?", [rid], (x) => ({ status: "batal", versi: Number(x.versi) + 1, updated_at: kini() })))[0];
      } else if (act === "notulen") {
        const not = trimPg(teks(g("notulen")) ?? ""), tl = teks(g("tindak_lanjut"));
        if (!pusat || oldm.status !== "terjadwal" || String(oldm.waktu) > nowM || panjang(not) < 3 || panjang(not) > 12000 || panjang(tl ?? "") > 12000)
          throw new GalatRpc("Notulen diisi Akunting setelah waktu meeting terjadwal");
        nm = (await ubah(k, "laporan_meeting", "id = ?", [rid], (x) => ({ status: "selesai", notulen: not, tindak_lanjut: tl ?? "", versi: Number(x.versi) + 1, updated_at: kini() })))[0];
      } else throw new GalatRpc("Aksi meeting tidak valid");
      await sisip(k, "laporan_meeting_riwayat", { meeting_id: nm.id, laporan_id: l, sebelum: keJsonPg("laporan_meeting", oldm), sesudah: keJsonPg("laporan_meeting", nm), alasan, aktor: uid });
      for (const v of peserta(nm)) if (v !== uid)
        await sisip(k, "notifikasi", { pengguna_id: v, judul: "Meeting laporan diperbarui", isi: `${nm.judul} · ${nm.status}`, tautan: `/laporan/${l}/tindak-lanjut` });
    }
    hasil = { id: nm!.id, ok: "Meeting tersimpan" };
  } else throw new GalatRpc("Aksi tidak dikenal");
  await k.c.query("INSERT INTO laporan_lanjut_internal__perintah (id, aktor, payload, hasil) VALUES (?, ?, ?, ?)", [req, uid, JSON.stringify(p), JSON.stringify(hasil)]);
  return hasil;
}

/** kontak_mitra_laporan(l) → laporan_lanjut_internal.kontak_mitra */
export async function kontakMitraLaporan(k: Konteks, a: { l: string | null }) {
  if (k.uid == null || !(await satu(k, "SELECT 1 FROM pengguna WHERE id = ? AND status = 'aktif'", [k.uid])) || !(await pusatLap(k))) throw new GalatRpc("Tidak diizinkan");
  const o = (await satu(k, "SELECT b.outlet_id FROM laporan_bulanan b JOIN outlet t ON t.id = b.outlet_id AND t.deleted_at IS NULL WHERE b.id = ? AND b.mode = 'asli' AND b.deleted_at IS NULL", [a.l]))?.outlet_id ?? null;
  if (o == null) throw new GalatRpc("Laporan tidak tersedia");
  const bt = (s: unknown) => { if (s == null) return null; const x = String(s).replace(/^ +| +$/g, ""); return x === "" ? null : x; };
  const perj = "EXISTS (SELECT 1 FROM perjanjian p WHERE p.mitra_id = m.id AND p.outlet_id = ? AND p.mode = 'asli' AND p.deleted_at IS NULL)";
  const a1 = await q(k, `SELECT m.id, m.pengguna_id, m.nama, m.no_hp, u.no_hp u_hp, ${perj} pj FROM mitra m LEFT JOIN pengguna u ON u.id = m.pengguna_id
    WHERE m.deleted_at IS NULL AND (${perj} OR (u.status = 'aktif' AND EXISTS (SELECT 1 FROM penugasan t WHERE t.pengguna_id = u.id AND t.peran = 'mitra' AND t.outlet_id = ?)))`, [o, o, o]);
  const a2 = await q(k, `SELECT u.id, u.nama, u.no_hp FROM pengguna u WHERE u.status = 'aktif' AND EXISTS (SELECT 1 FROM penugasan t WHERE t.pengguna_id = u.id AND t.peran = 'mitra' AND t.outlet_id = ?)
    AND NOT EXISTS (SELECT 1 FROM mitra m WHERE m.pengguna_id = u.id)`, [o]);
  const kontak = [
    ...a1.map((m) => ({ k: m.pengguna_id != null ? `akun:${m.pengguna_id}` : `mitra:${m.id}`, id: `mitra:${m.id}`, nama: m.nama, no_hp: bt(m.no_hp) ?? bt(m.u_hp), prioritas: Number(m.pj) ? 0 : 1 })),
    ...a2.map((u) => ({ k: `akun:${u.id}`, id: `akun:${u.id}`, nama: u.nama, no_hp: bt(u.no_hp), prioritas: 2 })),
  ];
  const unik = new Map<string, (typeof kontak)[number]>();
  for (const c of [...kontak].sort((x, y) => x.prioritas - y.prioritas || urutNama(x.id, y.id))) if (!unik.has(c.k)) unik.set(c.k, c);
  return [...unik.values()].sort((x, y) => (x.nama == null ? 1 : y.nama == null ? -1 : urutNama(x.nama, y.nama)) || urutNama(x.id, y.id)).map((c) => ({ id: c.id, nama: c.nama, no_hp: c.no_hp }));
}

/** simpan_rekening_mitra_laporan(p_outlet, p_bank, p_nomor, p_nama) */
export async function simpanRekeningMitraLaporan(k: Konteks, a: { p_outlet: string | null; p_bank: string | null; p_nomor: string | null; p_nama: string | null }) {
  const bank = trimPg(a.p_bank ?? "") || null;
  const nomor = (a.p_nomor ?? "").replace(/\s/g, "");
  const nama = trimPg(a.p_nama ?? "") || null;
  if (k.uid == null || !(await punyaPeran(k, ["owner", "admin_pusat", "finance"]))) throw new GalatRpc("Tidak diizinkan");
  if (a.p_outlet == null) throw new GalatRpc("Outlet tidak valid");
  const ok = (bank == null && nomor === "" && nama == null) || (panjang(bank ?? "") >= 2 && panjang(bank ?? "") <= 80 && /^[0-9]{6,34}$/.test(nomor) && panjang(nama ?? "") >= 2 && panjang(nama ?? "") <= 120);
  if (!ok) throw new GalatRpc("Isi nama bank, nomor rekening 6–34 angka, dan nama pemilik");
  const mid = (await satu(k, "SELECT pj.mitra_id FROM perjanjian pj WHERE pj.outlet_id = ? AND pj.mode = 'asli' AND pj.deleted_at IS NULL ORDER BY pj.id LIMIT 1", [a.p_outlet]))?.mitra_id ?? null;
  if (mid == null) throw new GalatRpc("Outlet belum terhubung ke data mitra");
  const r = await ubah(k, "mitra", "id = ?", [mid], { bank, no_rekening: nomor === "" ? null : nomor, atas_nama: nama });
  if (!r.length) throw new GalatRpc("Data mitra tidak ditemukan");
  return null;
}
