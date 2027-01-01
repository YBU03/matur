// Klien MySQL/MariaDB berantarmuka supabase-js (subset yang dipakai aplikasi): from(), rpc(), auth, storage.
// Dipakai bila MATOER_DB=mysql (lihat src/lib/supabase/server.ts). Kode halaman/action tidak perlu berubah.
import { denganPengguna, transaksiPengguna } from "../db";
import { cekSesi, gantiPassword, GalatAuth, keluar, masuk, verifikasiOtp, buatOtp } from "../auth";
import { hapusBerkas, unggah, urlBertanda, urlPublik } from "../berkas";
import { rpcMysql } from "../rpc";
import { Kueri, type Ctx, type GalatPg } from "./kueri";
import { pesanGalat } from "../galat";

export const COOKIE_SESI = "matoer_sesi";

/** Penyimpan token sesi: cookie (klien utama) atau memori (klien terpisah, mis. persetujuan SPV). */
export type Penyimpan = { baca(): string | null | undefined; tulis(token: string, kedaluwarsa: string): void; hapus(): void };
export const penyimpanMemori = (): Penyimpan => { let t: string | null = null; return { baca: () => t, tulis: (x) => { t = x; }, hapus: () => { t = null; } }; };

const galatAuth = (e: unknown) => {
  const g = e as GalatAuth;
  return { name: "AuthApiError", status: g?.kode === "terlalu_banyak" ? 429 : 400, code: g?.kode === "kredensial_salah" ? "invalid_credentials" : g?.kode ?? "unexpected_failure", message: g?.message ?? String(e) };
};
const galatUmum = (e: unknown): GalatPg & { statusCode?: string } => {
  const m = pesanGalat(e);
  return { message: m, code: /already exists/i.test(m) ? "409" : "400", details: null, hint: null, statusCode: /already exists/i.test(m) ? "409" : /not found/i.test(m) ? "404" : "400" };
};

async function keBuffer(isi: unknown): Promise<{ buf: Buffer; mime?: string }> {
  if (Buffer.isBuffer(isi)) return { buf: isi };
  if (isi instanceof Uint8Array) return { buf: Buffer.from(isi) };
  if (isi instanceof ArrayBuffer) return { buf: Buffer.from(isi) };
  if (typeof Blob !== "undefined" && isi instanceof Blob) return { buf: Buffer.from(await isi.arrayBuffer()), mime: isi.type || undefined };
  if (typeof isi === "string") return { buf: Buffer.from(isi) };
  throw new Error("Isi file tidak dikenali");
}

export function klienMysql(penyimpan: Penyimpan, opsi: { layanan?: boolean; info?: () => Promise<{ ip?: string; userAgent?: string }> } = {}) {
  let uidCache: Promise<string | null> | null = null;
  let tokenCache: string | null | undefined;
  const uid = () => {
    const t = penyimpan.baca() ?? null;
    if (!uidCache || t !== tokenCache) { tokenCache = t; uidCache = cekSesi(t); }
    return uidCache;
  };
  const ctx: Ctx = { uid, layanan: opsi.layanan };
  const info = async () => (opsi.info ? await opsi.info() : {});
  const setelahMasuk = (h: { token: string; akunId: string; kedaluwarsa: string }) => {
    penyimpan.tulis(h.token, h.kedaluwarsa);
    tokenCache = h.token; uidCache = Promise.resolve(h.akunId);
  };
  const pengguna = async () => {
    const id = await uid();
    if (!id) return null;
    const r = await denganPengguna(id, async (c) => (await c.query("SELECT id, email FROM akun WHERE id = ?", [id]))[0] as { id: string; email: string }[]);
    return r[0] ? { id: r[0].id, email: r[0].email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {} } : null;
  };

  const auth = {
    async getClaims() {
      const u = await pengguna();
      return u ? { data: { claims: { sub: u.id, email: u.email, role: "authenticated" } }, error: null } : { data: null, error: null };
    },
    async getUser() {
      const u = await pengguna();
      return u ? { data: { user: u }, error: null } : { data: { user: null }, error: { name: "AuthSessionMissingError", message: "Auth session missing!", status: 400 } };
    },
    async getSession() {
      const u = await pengguna();
      const t = penyimpan.baca();
      return { data: { session: u && t ? { access_token: t, token_type: "bearer", user: u } : null }, error: null };
    },
    async signInWithPassword(p: { email: string; password: string }) {
      try { const h = await masuk(p.email, p.password, await info()); setelahMasuk(h); return { data: { user: { id: h.akunId, email: p.email.trim().toLowerCase() }, session: { access_token: h.token } }, error: null }; }
      catch (e) { return { data: { user: null, session: null }, error: galatAuth(e) }; }
    },
    async signInWithOtp(p: { email: string; options?: { shouldCreateUser?: boolean } }) {
      try {
        const kode = await buatOtp(p.email, "email");
        if (kode) await kirimOtp(p.email, kode);
        return { data: {}, error: null };
      } catch (e) { return { data: {}, error: galatAuth(e) }; }
    },
    async verifyOtp(p: { email: string; token: string; type: "email" | "recovery" | "signup" | "magiclink" }) {
      try { const h = await verifikasiOtp(p.email, p.token, p.type === "magiclink" ? "email" : p.type, await info()); setelahMasuk(h); return { data: { user: { id: h.akunId } }, error: null }; }
      catch (e) { return { data: { user: null, session: null }, error: galatAuth(e) }; }
    },
    async signOut(_o: { scope?: "local" | "global" | "others" } = {}) {
      const t = penyimpan.baca();
      if (t) await keluar(t, _o.scope === "global").catch(() => {});
      penyimpan.hapus(); tokenCache = null; uidCache = Promise.resolve(null);
      return { error: null };
    },
    async updateUser(p: { password?: string }) {
      const id = await uid();
      if (!id) return { data: { user: null }, error: { name: "AuthSessionMissingError", message: "Auth session missing!", status: 400 } };
      try { if (p.password) await gantiPassword(id, p.password, penyimpan.baca() ?? undefined); return { data: { user: await pengguna() }, error: null }; }
      catch (e) { return { data: { user: null }, error: { name: "AuthApiError", message: (e as Error).message, status: 422 } }; }
    },
  };

  const storage = {
    from(bucket: string) {
      return {
        async upload(nama: string, isi: unknown, o: { contentType?: string; upsert?: boolean } = {}) {
          try {
            const { buf, mime } = await keBuffer(isi);
            const id = await uid();
            await transaksiPengguna(id, (c) => unggah({ c, uid: id }, bucket, nama, buf, o.contentType || mime || "application/octet-stream", { upsert: o.upsert }));
            return { data: { path: nama, id: nama, fullPath: `${bucket}/${nama}` }, error: null };
          } catch (e) { return { data: null, error: galatUmum(e) }; }
        },
        async createSignedUrl(nama: string, detik: number) {
          try { const id = await uid(); const r = await denganPengguna(id, (c) => urlBertanda({ c, uid: id }, bucket, nama, detik)); return { data: { signedUrl: r.signedUrl }, error: null }; }
          catch (e) { return { data: null, error: galatUmum(e) }; }
        },
        async createSignedUrls(nama: string[], detik: number) {
          const id = await uid();
          const data = await denganPengguna(id, async (c) => {
            const out: { path: string; signedUrl: string | null; error: string | null }[] = [];
            for (const n of nama) {
              try { out.push({ path: n, signedUrl: (await urlBertanda({ c, uid: id }, bucket, n, detik)).signedUrl, error: null }); }
              catch (e) { out.push({ path: n, signedUrl: null, error: (e as Error).message }); }
            }
            return out;
          });
          return { data, error: null };
        },
        getPublicUrl(nama: string) { return { data: { publicUrl: urlPublik(bucket, nama) } }; },
        async remove(nama: string[]) {
          try { const id = await uid(); const r = await transaksiPengguna(id, (c) => hapusBerkas({ c, uid: id }, bucket, nama, { layanan: opsi.layanan })); return { data: r.map((name) => ({ name })), error: null }; }
          catch (e) { return { data: null, error: galatUmum(e) }; }
        },
      };
    },
  };

  return {
    from: (tabel: string) => new Kueri(ctx, tabel),
    async rpc(nama: string, argumen: Record<string, unknown> = {}) {
      try { return { data: await rpcMysql(await uid(), nama, argumen), error: null, count: null, status: 200, statusText: "OK" }; }
      catch (e) {
        const m = pesanGalat(e);
        if (!(e as { errno?: number }).errno && !/GalatRpc/.test((e as Error)?.constructor?.name ?? "")) console.error("[rpc-mysql]", nama, e);
        return { data: null, error: { message: m, code: "P0001", details: null, hint: null }, count: null, status: 400, statusText: "Bad Request" };
      }
    },
    auth,
    storage,
  };
}

/** Kirim kode OTP lewat Brevo (kunci di env server BREVO_API_KEY). */
async function kirimOtp(email: string, kode: string) {
  const kunci = process.env.BREVO_API_KEY;
  if (!kunci) throw new GalatAuth("kredensial_salah", "Pengiriman email belum dikonfigurasi");
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": kunci, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: { name: "Matoer", email: process.env.EMAIL_PENGIRIM ?? "no-reply@matoer.id" },
      to: [{ email }],
      subject: "Kode masuk Matoer",
      htmlContent: `<p>Kode masuk Matoer Anda:</p><p style="font-size:24px;font-weight:bold;letter-spacing:4px">${kode}</p><p>Berlaku 10 menit. Abaikan email ini bila Anda tidak meminta kode.</p>`,
    }),
  });
  if (!r.ok) throw new GalatAuth("kredensial_salah", "Email kode gagal dikirim");
}

export type KlienMysql = ReturnType<typeof klienMysql>;
