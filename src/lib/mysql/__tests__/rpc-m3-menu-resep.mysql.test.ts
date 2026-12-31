// Uji pembanding M3b: atur_resep_menu, atur_varian_menu, atur_rumus_hpp, tambah_hpp.
import { afterAll, beforeAll, describe, it } from "vitest";
import type { PoolConnection } from "mysql2/promise";
import { lit, samarId, siapkanUji } from "./banding-rpc";
import type { Konteks } from "../rpc/dasar";

const URL_UJI = process.env.MYSQL_UJI_URL;
const d = URL_UJI ? describe : describe.skip;
const T = 300000;
const B1 = "7f3767ea-7cb3-4abd-8c6f-23c6b400706e", B2 = "cc5d622b-5b12-4901-a634-48f5edf8f8c8", B3 = "c2b0f0f5-9826-46cc-8be6-123756efc5d7";
const M1 = "6378c1af-6718-42a9-98b0-9f0f1e461eec", M7 = "70ad7eaf-bda4-424e-8142-70e793683b3c", M8 = "01c84b77-d943-42d7-966c-c565a7a8ace3", M12 = "1f1a0875-ada5-4e2f-8698-798963821e8b";
const K1 = "0d000000-0000-4000-8000-000000000601", K2 = "0d000000-0000-4000-8000-000000000602";
const V_EXTRA_M12 = "07550d2f-d6a5-4193-aa61-d213e7d2186b";
const KAT = "de8862b7-41d7-4df7-ba18-3657188431f5", KAT2 = "9cb778c6-52a4-454b-b995-a7061c89a9f1";

function fixture(sql: string[]) {
  return {
    pg: ["set session_replication_role = replica", ...sql, "set session_replication_role = origin"].join(";\n"),
    my: async (c: PoolConnection) => { for (const s of sql) await c.query(s.replace(/(?<!:)\btrue\b/g, "1").replace(/(?<!:)\bfalse\b/g, "0")); },
  };
}
const urutKemasan = (h: unknown) => (h && typeof h === "object" && "kemasan" in (h as object) ? { ...(h as object), kemasan: [...((h as { kemasan: string[] }).kemasan)].sort() } : h);

d("M3b: resep/varian/HPP menu (PG vs MySQL)", async () => {
  const R = await import("../rpc/index");
  let u: Awaited<ReturnType<typeof siapkanUji>>;
  beforeAll(async () => { u = await siapkanUji(URL_UJI!); });
  afterAll(async () => { await u.db.tutupPool(); });
  const p1 = (nama: string, p: unknown) => [`select ${nama}(${lit(p)})`, (k: Konteks) => R.panggilRpc(k, nama, { p })] as const;
  const ab = ["log_aktivitas.nilai_lama[]", "log_aktivitas.nilai_lama.kemasan[]"];

  it("atur resep", { timeout: T }, async () => {
    const { banding } = u;
    const fx = fixture([`update menu set titipan = true where id = '${M8}'`]);
    const ok = { ...fx, harusOk: true, abaikan: ab };
    await banding("resep ganti", "owner", ...p1("atur_resep_menu", { menu_id: M1, bahan: [{ bahan_id: B1, takaran: "12.5", satuan: " sdm " }, { bahan_id: B2, takaran: 3, satuan: null }] }), ok);
    await banding("resep kosong", "finance", ...p1("atur_resep_menu", { menu_id: M1, bahan: [] }), ok);
    await banding("resep hrd", "hrd", ...p1("atur_resep_menu", { menu_id: M12, bahan: [{ bahan_id: B3, takaran: 0.125 }] }), ok);
    await banding("resep takaran 4 desimal", "owner", ...p1("atur_resep_menu", { menu_id: M1, bahan: [{ bahan_id: B1, takaran: "1.2345" }] }), fx);
    await banding("resep takaran 0", "owner", ...p1("atur_resep_menu", { menu_id: M1, bahan: [{ bahan_id: B1, takaran: 0 }] }), fx);
    await banding("resep satuan panjang", "owner", ...p1("atur_resep_menu", { menu_id: M1, bahan: [{ bahan_id: B1, takaran: 1, satuan: "x".repeat(21) }] }), fx);
    await banding("resep satuan angka", "owner", ...p1("atur_resep_menu", { menu_id: M1, bahan: [{ bahan_id: B1, takaran: 1, satuan: 5 }] }), fx);
    await banding("resep berulang", "owner", ...p1("atur_resep_menu", { menu_id: M1, bahan: [{ bahan_id: B1, takaran: 1 }, { bahan_id: B1, takaran: 2 }] }), fx);
    await banding("resep bahan hilang", "owner", ...p1("atur_resep_menu", { menu_id: M1, bahan: [{ bahan_id: K1, takaran: 1 }] }), fx);
    await banding("resep titipan", "owner", ...p1("atur_resep_menu", { menu_id: M8, bahan: [] }), fx);
    await banding("resep menu hilang", "owner", ...p1("atur_resep_menu", { menu_id: K1, bahan: [] }), fx);
    await banding("resep bukan array", "owner", ...p1("atur_resep_menu", { menu_id: M1, bahan: {} }), fx);
    await banding("resep kasir", "kasir1", ...p1("atur_resep_menu", { menu_id: M1, bahan: [] }), fx);
  });

  it("atur varian", { timeout: T }, async () => {
    const { banding } = u;
    const fx = fixture([
      `insert into menu(id, mode, nama, harga_langsung, harga_ojol, aktif, induk_id, kemasan, urutan) values ('${K1}', 'asli', 'Menu 12 (Cup)', 20000, 23000, true, '${M12}', 'Cup', 1), ('${K2}', 'asli', 'Menu 12 (Botol)', 30000, 33000, true, '${M12}', 'Botol', 1)`,
      `insert into varian(id, mode, menu_id, grup, nama, tambahan_harga) values ('0d000000-0000-4000-8000-000000000611', 'asli', '${K1}', 'Extra', 'Extra Shot', 4000), ('0d000000-0000-4000-8000-000000000612', 'asli', '${K2}', 'Gula', 'Less Sugar', 0)`,
      `insert into resep(id, mode, menu_id, varian_id, bahan_id, takaran) values ('0d000000-0000-4000-8000-000000000621', 'asli', '${M12}', '${V_EXTRA_M12}', '${B2}', 18)`,
    ]);
    const ok = { ...fx, harusOk: true, abaikan: ab, hasil: (h: unknown) => samarId(urutKemasan(h)) };
    const opsi = [{ grup: "Extra", nama: " extra shot ", tambahan_harga: 5000 }, { grup: "Gula", nama: "Normal" }, { grup: "Suhu", nama: "Hot", tambahan_harga: "0" }];
    await banding("varian lengkap", "owner", ...p1("atur_varian_menu", { menu_id: M12, kemasan: [{ id: K1, nama: " Cup Besar ", harga_langsung: 21000, harga_ojol: "24000", aktif: false }, { nama: "Can", harga_langsung: 25000, harga_ojol: 28000 }], opsi }), ok);
    await banding("varian kosong", "hrd", ...p1("atur_varian_menu", { menu_id: M12, kemasan: [], opsi: [] }), ok);
    await banding("varian menu baru", "gudang", ...p1("atur_varian_menu", { menu_id: M1, kemasan: [{ nama: "Ice", harga_langsung: 1, harga_ojol: 2 }, { nama: "Hot", harga_langsung: 1, harga_ojol: 2 }], opsi: [{ grup: "Gula", nama: "Less Sugar" }] }), ok);
    await banding("varian kemasan berubah", "owner", ...p1("atur_varian_menu", { menu_id: M1, kemasan: [{ id: K1, nama: "Cup", harga_langsung: 1, harga_ojol: 1 }], opsi: [] }), fx);
    await banding("varian anak", "owner", ...p1("atur_varian_menu", { menu_id: K1, kemasan: [], opsi: [] }), fx);
    await banding("varian harga salah", "owner", ...p1("atur_varian_menu", { menu_id: M12, kemasan: [{ nama: "Cup", harga_langsung: -1, harga_ojol: 1 }], opsi: [] }), fx);
    await banding("varian nama sama", "owner", ...p1("atur_varian_menu", { menu_id: M12, kemasan: [{ nama: "Cup", harga_langsung: 1, harga_ojol: 1 }, { nama: " cup", harga_langsung: 1, harga_ojol: 1 }], opsi: [] }), fx);
    await banding("varian grup salah", "owner", ...p1("atur_varian_menu", { menu_id: M12, kemasan: [], opsi: [{ grup: "Lain", nama: "x" }] }), fx);
    await banding("varian opsi sama", "owner", ...p1("atur_varian_menu", { menu_id: M12, kemasan: [], opsi: [{ grup: "Gula", nama: "A" }, { grup: "Gula", nama: "a " }] }), fx);
    await banding("varian format", "owner", ...p1("atur_varian_menu", { menu_id: M12, kemasan: {}, opsi: [] }), fx);
    await banding("varian terlalu banyak", "owner", ...p1("atur_varian_menu", { menu_id: M12, kemasan: Array.from({ length: 13 }, (_, i) => ({ nama: `K${i}`, harga_langsung: 1, harga_ojol: 1 })), opsi: [] }), fx);
    await banding("varian finance", "finance", ...p1("atur_varian_menu", { menu_id: M12, kemasan: [], opsi: [] }), fx);
  });

  it("rumus & tambah HPP", { timeout: T }, async () => {
    const { banding } = u;
    const fx = fixture([`update resep set deleted_at = '2026-12-20 00:00:00' where menu_id = '${M7}'`, `update bahan set harga_pokok = 12.3456 where id = '${B1}'`]);
    const rh = (r: unknown, g: unknown) => [`select atur_rumus_hpp(${lit(r)}, ${lit(g)})`, (k: Konteks) => R.panggilRpc(k, "atur_rumus_hpp", { p_rumus: r, p_grup: g })] as const;
    await banding("rumus", "finance", ...rh({ kiriman_gudang: "false", titipan: true, label_titipan: `  ${"L".repeat(70)} ` }, { [KAT]: "beban", [KAT2]: "abc" }), { ...fx, harusOk: true });
    await banding("rumus default", "owner", ...rh({}, null), { ...fx, harusOk: true });
    await banding("rumus grup salah", "owner", ...rh({}, [1]), fx);
    await banding("rumus bool salah", "owner", ...rh({ titipan: "ya" }, {}), fx);
    await banding("rumus hrd", "hrd", ...rh({}, {}), fx);
    const ok = { ...fx, harusOk: true, hasil: samarId };
    await banding("hpp menu lama", "owner", ...p1("tambah_hpp", { menu_id: M7, seri: "Hot", bahan: [{ id: B1, qty: "2.5" }, { id: B3, qty: 1 }] }), ok);
    await banding("hpp menu baru", "gudang", ...p1("tambah_hpp", { nama: " Kopi Baru ", harga: 20000, harga_ojol: "25000", kategori_id: "", bahan: [{ id: B2, qty: 3 }] }), ok);
    await banding("hpp seri salah", "owner", ...p1("tambah_hpp", { menu_id: M7, seri: "Dingin", bahan: [{ id: B1, qty: 1 }] }), fx);
    await banding("hpp bahan kosong", "owner", ...p1("tambah_hpp", { menu_id: M7, bahan: [] }), fx);
    await banding("hpp sudah resep", "owner", ...p1("tambah_hpp", { menu_id: M1, bahan: [{ id: B1, qty: 1 }] }), fx);
    await banding("hpp seri ada", "owner", ...p1("tambah_hpp", { menu_id: M8, bahan: [{ id: B1, qty: 1 }] }), fx);
    await banding("hpp berulang", "owner", ...p1("tambah_hpp", { menu_id: M7, bahan: [{ id: B1, qty: 1 }, { id: B1, qty: 2 }] }), fx);
    await banding("hpp takaran", "owner", ...p1("tambah_hpp", { menu_id: M7, bahan: [{ id: B1, qty: 0 }] }), fx);
    await banding("hpp nama kosong", "owner", ...p1("tambah_hpp", { nama: " ", harga: 1, harga_ojol: 1, bahan: [{ id: B1, qty: 1 }] }), fx);
    await banding("hpp spv", "spv", ...p1("tambah_hpp", { menu_id: M7, bahan: [{ id: B1, qty: 1 }] }), fx);
  });
});
