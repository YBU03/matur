// M5c: kebijakan akses file — port 1:1 kebijakan RLS `storage.objects` Supabase (36 kebijakan, 11 bucket).
// aksi: baca (SELECT), unggah (INSERT), ganti (UPDATE, untuk upsert), hapus (DELETE; seperti PG, juga butuh SELECT).
import { q, satu, type Konteks } from "../rpc/dasar";
import { bolehOutlet, kelolaSdm, punyaPeran } from "../rpc/izin";
import { peranDiOutlet } from "../rpc/umum";
import { bolehGudang } from "../rpc/gudang";
import { bolehLaporan } from "../rpc/kas";
import { lihatStokOutlet, penggunaAktif, stokPusat } from "../rpc/stok-outlet";

export type AksiBerkas = "baca" | "unggah" | "ganti" | "hapus";
export type Objek = { bucket_id: string; name: string; created_at?: string | Date | null };

/** storage.foldername(name)[i] (1-based; hanya folder, tanpa nama file) */
export const folder = (nama: string, i: number) => { const f = nama.split("/").slice(0, -1); return f[i - 1] ?? null; };
/** split_part(name, '/', i) */
export const bagian = (nama: string, i: number) => nama.split("/")[i - 1] ?? "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const adminProyek = (k: Konteks) => punyaPeran(k, ["owner", "admin_pusat"]);
const ada = async (k: Konteks, sql: string, p: unknown[]) => Boolean(await satu(k, sql, p));
const proyekOutlet = async (k: Konteks, p: string | null) => (p && UUID.test(p) ? ((await satu(k, "SELECT outlet_id FROM proyek WHERE id = ?", [p]))?.outlet_id as string) ?? null : null);
const bolehProyek = async (k: Konteks, p: string | null) => (await adminProyek(k)) || (await bolehOutlet(k, await proyekOutlet(k, p)));
const samaUid = (k: Konteks, x: string | null) => k.uid != null && x === k.uid;

/** public.operasional_boleh(o, jenis) */
async function operasionalBoleh(k: Konteks, o: string | null, jenis: string | null) {
  if (k.uid == null || o == null || !UUID.test(o)) return false;
  const pusat = jenis === "kiriman" ? ["owner", "admin_pusat", "admin_gudang", "finance"] : ["owner", "admin_pusat", "finance"];
  return (await punyaPeran(k, pusat)) || (await peranDiOutlet(k, o, ["kasir", "barista", "spv"]));
}
/** snap_sandbox_internal.boleh_admin() */
const snapAdmin = async (k: Konteks) => k.uid != null && ada(k, "SELECT 1 FROM pengguna u JOIN penugasan p ON p.pengguna_id = u.id WHERE u.id = ? AND u.status = 'aktif' AND p.peran IN ('owner','admin_pusat','finance') LIMIT 1", [k.uid]);
/** promo_internal.akunting() */
const akunting = async (k: Konteks) => (await penggunaAktif(k)) && (await punyaPeran(k, ["owner", "admin_pusat", "finance"]));
/** stok_outlet_internal.foto_izin(path, tulis) */
async function fotoStokIzin(k: Konteks, p: string, tulis: boolean) {
  if (!/^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(p)) return false;
  const o = bagian(p, 1);
  if (!UUID.test(o)) return false;
  if (!tulis) return lihatStokOutlet(k, o);
  return (await lihatStokOutlet(k, o)) && ((await stokPusat(k)) || (await peranDiOutlet(k, o, ["spv"]))) && samaUid(k, bagian(p, 2));
}
/** laporan_lanjut_internal.bukti_baca(path) */
async function buktiLaporanBaca(k: Konteks, p: string) {
  for (const r of await q(k, `SELECT laporan_id FROM laporan_bayar WHERE bukti = ?
    UNION SELECT laporan_id FROM laporan_bayar_riwayat WHERE JSON_UNQUOTE(JSON_EXTRACT(sesudah, '$.bukti')) = ? OR JSON_UNQUOTE(JSON_EXTRACT(sebelum, '$.bukti')) = ?`, [p, p, p]))
    if (await bolehLaporan(k, String(r.laporan_id))) return true;
  return false;
}
/** pos_kas_internal.foto_staf_pos(path) */
const fotoStafPos = (k: Konteks, p: string) => k.uid != null && ada(k, `SELECT 1 FROM profil_karyawan pk JOIN pengguna u ON u.id = pk.pengguna_id AND u.status = 'aktif'
  JOIN penugasan t ON t.pengguna_id = u.id AND t.peran IN ('kasir','barista','spv')
  JOIN pos_perangkat d ON d.outlet_id = t.outlet_id AND d.akun_id = ? AND d.status = 'aktif'
  JOIN matur_internal__pos_outlet_akses a ON a.outlet_id = d.outlet_id AND a.aktif AND a.deleted_at IS NULL AND d.kredensial_at >= a.diubah_at
  WHERE pk.foto_path = ? LIMIT 1`, [k.uid, p]);
/** public.boleh_foto_profil(name) */
async function fotoProfil(k: Konteks, p: string) {
  if (k.uid == null) return false;
  if (bagian(p, 1) === k.uid || (await punyaPeran(k, ["owner", "hrd", "admin_pusat"]))) return true;
  for (const t of await q(k, "SELECT outlet_id FROM penugasan WHERE pengguna_id = ? AND peran IN ('kasir','barista','spv') AND outlet_id IS NOT NULL", [bagian(p, 1)]))
    if (await bolehOutlet(k, String(t.outlet_id))) return true;
  return false;
}
/** pengguna_internal.boleh_edit(uid) */
async function bolehEditPengguna(k: Konteks, u: string | null) {
  if (k.uid == null || u == null || !UUID.test(u) || !(await punyaPeran(k, ["owner", "admin_pusat"]))) return false;
  if (!(await ada(k, "SELECT 1 FROM pengguna WHERE id = ? AND status <> 'dihapus' AND NOT akun_tablet", [u]))) return false;
  return (await punyaPeran(k, ["owner"])) || !(await ada(k, "SELECT 1 FROM penugasan WHERE pengguna_id = ? AND peran = 'owner'", [u]));
}

type Aturan = Partial<Record<AksiBerkas, (k: Konteks, o: Objek) => Promise<boolean>>>;
const ATURAN: Record<string, Aturan> = {
  absensi: {
    baca: async (k, { name: n }) => (await punyaPeran(k, ["owner", "admin_pusat"])) || samaUid(k, folder(n, 1)) || (await punyaPeran(k, ["owner", "hrd"]))
      || (await (async () => { for (const a of await q(k, "SELECT outlet_id FROM absensi WHERE masuk_foto = ? OR pulang_foto = ?", [n, n])) if (await kelolaSdm(k, String(a.outlet_id))) return true; return false; })()),
    unggah: async (k, { name: n }) => samaUid(k, folder(n, 1)),
    hapus: (k) => punyaPeran(k, ["owner", "admin_pusat"]),
  },
  proyek: {
    baca: async (k, { name: n }) => {
      const f2 = folder(n, 2);
      if (f2 === "belanja" && ((await adminProyek(k)) || (await (async () => { for (const b of await q(k, "SELECT proyek_id FROM belanja_proyek WHERE nota_path = ?", [n])) if (await bolehProyek(k, String(b.proyek_id))) return true; return false; })()))) return true;
      if (f2 === "desain") for (const d of await q(k, "SELECT proyek_id FROM desain_proyek WHERE path = ?", [n])) if ((await adminProyek(k)) || (await bolehOutlet(k, await proyekOutlet(k, String(d.proyek_id))))) return true;
      if (f2 === "dokumen") for (const d of await q(k, "SELECT proyek_id FROM dokumen_proyek WHERE path = ?", [n])) if (await bolehProyek(k, String(d.proyek_id))) return true;
      for (const f of await q(k, "SELECT diunggah_oleh, status FROM foto_progres WHERE path = ?", [n]))
        if ((await adminProyek(k)) || samaUid(k, f.diunggah_oleh as string) || (f.status === "disetujui" && (await bolehOutlet(k, await proyekOutlet(k, folder(n, 1)))))) return true;
      return false;
    },
    unggah: async (k, { name: n }) => {
      const f1 = folder(n, 1), f2 = folder(n, 2), admin = await adminProyek(k);
      if (f2 === "belanja" && admin && f1 && (await ada(k, "SELECT 1 FROM proyek WHERE id = ? AND deleted_at IS NULL", [f1]))) return true;
      if ((f2 === "desain" || f2 === "dokumen") && admin) return true;
      return f1 != null && f2 != null && ada(k, "SELECT 1 FROM pekerjaan WHERE proyek_id = ? AND id = ? AND (? OR pic_id = ?) LIMIT 1", [f1, f2, admin ? 1 : 0, k.uid]);
    },
    hapus: async (k, { name: n }) => folder(n, 2) === "belanja" && (await adminProyek(k)) && !(await ada(k, "SELECT 1 FROM belanja_proyek WHERE nota_path = ?", [n])),
  },
  profil: {
    baca: async (k, { name: n }) => (await fotoStafPos(k, n)) || (await fotoProfil(k, n)),
    unggah: async (k, { name: n }) => samaUid(k, folder(n, 1)) || (await bolehEditPengguna(k, folder(n, 1))),
  },
  "dokumen-gudang": {
    baca: (k) => penggunaAktif(k),
    unggah: async (k, { name: n }) => (await bolehGudang(k, true)) && /^logo\/[0-9a-f-]{36}\.(png|jpg)$/.test(n),
    hapus: async (k, { name: n }) => (await bolehGudang(k, true)) && !(await ada(k, "SELECT 1 FROM pengaturan_dokumen_gudang WHERE logo_path = ?", [n])),
  },
  "laporan-bukti-bayar": {
    baca: (k, { name: n }) => buktiLaporanBaca(k, n),
    unggah: async (k, { name: n }) => k.uid != null && (await punyaPeran(k, ["owner", "admin_pusat", "finance"])) && bagian(n, 2) === k.uid
      && UUID.test(bagian(n, 1)) && ada(k, "SELECT 1 FROM laporan_bulanan WHERE id = ? AND mode = 'asli' AND deleted_at IS NULL", [bagian(n, 1)]),
  },
  menu: { unggah: (k) => punyaPeran(k, ["owner", "admin_pusat", "admin_gudang", "hrd"]) },
  "operasional-bukti": {
    baca: async (k, { name: n }) => ["kiriman", "setoran"].includes(folder(n, 1) ?? "") && operasionalBoleh(k, folder(n, 2), folder(n, 1)),
    unggah: async (k, { name: n }) => ["kiriman", "setoran"].includes(folder(n, 1) ?? "") && samaUid(k, folder(n, 3)) && operasionalBoleh(k, folder(n, 2), folder(n, 1)),
    hapus: async (k, o) => samaUid(k, folder(o.name, 3)) && o.created_at != null && new Date(`${String(o.created_at instanceof Date ? o.created_at.toISOString() : o.created_at).replace(" ", "T").replace(/Z?$/, "Z")}`).getTime() > Date.now() - 3600000
      && !(await ada(k, "SELECT 1 FROM setoran_omzet WHERE bukti_path = ?", [o.name])) && !(await ada(k, "SELECT 1 FROM penerimaan_kiriman WHERE foto_path = ?", [o.name])),
  },
  qris: {
    unggah: (k) => punyaPeran(k, ["owner", "admin_pusat", "admin_gudang"]),
    ganti: (k) => punyaPeran(k, ["owner", "admin_pusat", "admin_gudang"]),
  },
  "snap-sandbox-bukti": {
    baca: (k) => snapAdmin(k),
    unggah: async (k, { name: n }) => samaUid(k, folder(n, 1)) && snapAdmin(k),
  },
  "stok-outlet-bukti": {
    baca: (k, { name: n }) => fotoStokIzin(k, n, false),
    unggah: (k, { name: n }) => fotoStokIzin(k, n, true),
  },
  "subsidi-bukti": {
    baca: (k) => akunting(k),
    unggah: async (k, { name: n }) => (await akunting(k)) && samaUid(k, folder(n, 1)),
  },
};

/** Apakah pengguna `k.uid` boleh melakukan `aksi` pada objek. Tanpa kebijakan = ditolak (perilaku RLS). */
export async function izinBerkas(k: Konteks, aksi: AksiBerkas, o: Objek): Promise<boolean> {
  if (k.uid == null) return false; // semua kebijakan storage hanya untuk role authenticated
  const a = ATURAN[o.bucket_id];
  if (!a) return false;
  if (aksi === "hapus") return Boolean(a.baca && a.hapus && (await a.baca(k, o)) && (await a.hapus(k, o)));
  if (aksi === "ganti") return Boolean(a.baca && a.ganti && (await a.baca(k, o)) && (await a.ganti(k, o)));
  const f = a[aksi];
  return f ? f(k, o) : false;
}
