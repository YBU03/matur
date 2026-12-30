"use client";
import { tandaiSibuk } from "@/lib/mode-hemat";
import { usePosWorkspace } from "@/components/use-pos-workspace";
import { PosPromo, kunciPromo } from "@/components/pos-promo";
import { voucherBelumSiap } from "@/lib/voucher-kasir";
import { KotakPromoKasir } from "@/components/kotak-promo-kasir";
import type { Promo } from "@/lib/promo";
import { bagiPromo, hargaPromo } from "@/lib/promo-tampilan";
import type { PromoQuote } from "@/lib/promo";
import { QrisPaymentSuccess } from "@/components/qris-payment-success";
import { siapkanSuaraQris } from "@/lib/qris-payment-audio";
import { pakaiFeedbackQrisDinamis } from "@/lib/qris-payment-feedback";
import { QrisDemoDialog } from "@/components/qris-demo-dialog";
import { extraBerulang, namaAdditional, pulihkanAdditional } from "@/lib/pos-additional";
import { minta } from "@/components/dialog-tanya";

import Link from "next/link";
import { METODE_LANGSUNG, METODE_PLATFORM, metodePlatform, saranMetodeKanal } from "@/lib/metode-bayar";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Modal } from "@/components/confirm-edit";
import { QrisTampil, type QrisOutlet } from "@/components/qris-tampil";
import { formatRupiah } from "@/lib/format";
import {
  batalDraft,
  izinDiskonSpv,
  simpanDraft,
  type Checkout,
  type DraftItem,
  type Receipt,
} from "@/lib/pos-actions";
import {
  bacaAntrean,
  bacaPindahBeku,
  galatJaringan,
  hapusTertunda,
  kirimCheckout,
  simpanTertunda,
} from "@/lib/pos-offline";
import { ReceiptDialog } from "@/components/pos-receipt";
import { OmzetKasir } from "@/components/omzet-kasir";
import type { BayarStruk, StrukOutlet } from "@/lib/struk";

/** rincian pembayaran untuk struk (Tender & Change) dari data checkout */
function bayarStruk(c: { metode: string; diterima?: number; pembayaran?: { metode: string; nominal: number; diterima?: number }[] }): BayarStruk[] | undefined {
  if (c.pembayaran?.length) return c.pembayaran.map((b) => ({ metode: b.metode, nominal: b.nominal, diterima: b.diterima ?? null }));
  return undefined;
}

type Varian = {
  id: string;
  grup: string;
  nama: string;
  tambahan_harga: number;
};
export type PosMenu = {
  id: string;
  nama: string;
  kategori_id: string | null;
  harga_langsung: number;
  harga_ojol: number;
  foto_url: string | null;
  varian: Varian[];
  /** kemasan (Cup/Hot/Can) = anak menu dengan harga sendiri */
  induk_id?: string | null;
  kemasan?: string | null;
};
type Line = { key: string; menu: PosMenu; varian: Varian[]; qty: number };
export type Draft = {
  id: string;
  label: string | null;
  kanal: string;
  tipe: "dine_in" | "take_away";
  pelanggan: string | null;
  meja: string | null;
  diskon: number;
  items: DraftItem[];
  total: number;
  created_at: string;
  nama_pembuat: string | null;
};

// POS-02: kanal penjualan sesuai baris pendapatan di laporan
const KANAL = [
  ["langsung", "Langsung"],
  ["gofood", "GoFood"],
  ["grabfood", "GrabFood"],
  ["shopeefood", "ShopeeFood"],
  ["tiktok", "TikTok Go"],
  ["ruma_app", "Ruma App"],
  ["tumbler", "Tumbler"],
] as const;
// tampilan saja: warna kartu & ikon kategori (urutan kategori menentukan warna)
const WARNA_KAT = [
  "from-amber-100 to-amber-200 text-amber-800",
  "from-sky-100 to-sky-200 text-sky-800",
  "from-rose-100 to-rose-200 text-rose-800",
  "from-emerald-100 to-emerald-200 text-emerald-800",
  "from-violet-100 to-violet-200 text-violet-800",
  "from-orange-100 to-orange-200 text-orange-800",
  "from-teal-100 to-teal-200 text-teal-800",
  "from-lime-100 to-lime-200 text-lime-800",
  "from-stone-100 to-stone-200 text-stone-700",
];
function ikonKat(nama: string) {
  const n = nama.toLowerCase();
  if (/non[\s-]?(kopi|coffee)|susu|milk|choco|coklat|cokelat/.test(n)) return "🥛";
  if (/teh|tea|matcha/.test(n)) return "🍵";
  if (/kopi|coffee|espresso|latte|signature/.test(n)) return "☕";
  if (/jus|juice|soda|mocktail|squash|es\b|ice|frappe|blend/.test(n)) return "🧃";
  if (/dessert|kue|cake|manis|sweet/.test(n)) return "🍰";
  if (/snack|camil|roti|bread|pastry|gorengan/.test(n)) return "🥐";
  if (/makan|food|nasi|mie|rice|berat|main/.test(n)) return "🍛";
  if (/tambah|extra|add|topping|varian/.test(n)) return "➕";
  if (/titip/.test(n)) return "📦";
  if (/minum|drink|bever/.test(n)) return "🥤";
  return "🍽️";
}
const IKON_METODE: Record<string, string> = { tunai: "💵", qris: "📱", debit: "💳", transfer: "🏦" };
const OJOL = new Set(["gofood", "grabfood", "shopeefood", "tiktok"]);
const METODE = METODE_LANGSUNG;
const MULTI = new Set(["Extra"]); // grup varian yang boleh dipilih lebih dari satu

const priceFor = (kanal: string, l: Pick<Line, "menu" | "varian">) =>
  (OJOL.has(kanal) ? l.menu.harga_ojol : l.menu.harga_langsung) +
  l.varian.reduce((s, v) => s + v.tambahan_harga, 0);

const num = (s: string) => Number(s.replace(/\D/g, "")) || 0;

type Bayar = { metode: string; nominal: string; diterima: string };

/** Kirim ulang transaksi offline begitu online (server menolak duplikat lewat client_id). */
function useAntreanOffline() {
  const [jumlah, setJumlah] = useState(0);
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const refresh = () => {
      setOnline(navigator.onLine);
      bacaAntrean()
        .then((r) => setJumlah(r.length))
        .catch(() => {});
    };
    refresh();
    window.addEventListener("matoer-antrean", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    return () => {
      window.removeEventListener("matoer-antrean", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
    };
  }, []);
  return {
    jumlah,
    online,
    kirim: false,
    kirimSemua: () => window.dispatchEvent(new Event("pos-sync")),
  };
}

export function PosScreen({
  kategori,
  menus,
  outletNama,
  kasir,
  batasDiskon,
  drafts,
  sesiId,
  qris,
  izin,
  bisaBayar = true,
  struk = null,
}: {
  /** isi struk outlet (Pengaturan → Struk) */
  struk?: StrukOutlet | null;
  kategori: { id: string; nama: string }[];
  menus: PosMenu[];
  outletNama: string;
  kasir: string;
  batasDiskon: number;
  drafts: Draft[];
  sesiId: string;
  qris: QrisOutlet | null;
  izin: {
    id: string;
    sampai_at: string;
    server_at: string;
    client_at: number;
    offlineBoleh: boolean;
  };
  /** operator saat ini punya akses kasir; barista hanya input draft & antrean */
  bisaBayar?: boolean;
}) {
  const { ref: workspaceRef, wide } = usePosWorkspace();
  const orderBodyRef = useRef<HTMLDivElement>(null);
  const splitPanelRef = useRef<HTMLDivElement>(null);
  const [orderOptions, setOrderOptions] = useState(false);
  const [promoOptions, setPromoOptions] = useState(false);
  const [kat, setKat] = useState<string | null>(null);
  const [cari, setCari] = useState("");
  const [cart, setCart] = useState<Line[]>([]);
  const [picking, setPicking] = useState<PosMenu | null>(null);
  const [kanal, setKanal] = useState<string>("langsung");
  const [tipe, setTipe] = useState<"dine_in" | "take_away">("dine_in");
  const [pelanggan, setPelanggan] = useState("");
  const [meja, setMeja] = useState("");
  const [diskon, setDiskon] = useState("");
  const [metode, setMetode] = useState<string>("tunai");
  const pilihKanal = (nilai: string) => {
    setKanal(nilai);
    setMetode(lama => saranMetodeKanal(nilai, lama));
  };
  // QRIS: klik Bayar → QR tampil → kasir konfirmasi dana masuk → transaksi tersimpan
  const [demoCheckout, setDemoCheckout] = useState<Checkout | null>(null);
  const [demoReceipt, setDemoReceipt] = useState(false);
  const [qrisSuccessReady, setQrisSuccessReady] = useState<string | null>(null);
  const [qrisBayar, setQrisBayar] = useState<{ nominal: number; otorisasi?: string } | null>(null);
  const [diterima, setDiterima] = useState("");
  const [bayarTunai, setBayarTunai] = useState(false);
  const [err, setErr] = useState("");
  const [receipt, setReceipt] = useState<{
    r: Receipt;
    lines: Line[];
    demoLines?: {key:string;nama:string;qty:number;total:number}[];
    kanal: string;
    metode: string;
    offline?: boolean;
    bayar?: BayarStruk[];
  } | null>(null);
  const [pending, start] = useTransition();
  const [split, setSplit] = useState(false);
  const [bayarList, setBayarList] = useState<Bayar[]>([
    { metode: "tunai", nominal: "", diterima: "" },
    { metode: "qris", nominal: "", diterima: "" },
  ]);
  const [mintaSpv, setMintaSpv] = useState(false);
  const antrean = useAntreanOffline();
  const [draftId, setDraftId] = useState<string | null>(null);
  const [lihatDraft, setLihatDraft] = useState(false);
  const [info, setInfo] = useState("");
  // HP/tablet tegak: keranjang tampil sebagai lembar bawah, dibuka dari bar mengambang
  const [bukaKeranjang, setBukaKeranjang] = useState(false);
  const jumlahItem = cart.reduce((n, l) => n + l.qty, 0);
  useEffect(() => {
    if (!cart.length) setBukaKeranjang(false);
  }, [cart.length]);
  // Mode hemat tidak boleh aktif saat keranjang berisi (transaksi berjalan).
  useEffect(() => {
    tandaiSibuk("pos-keranjang", cart.length > 0);
    return () => tandaiSibuk("pos-keranjang", false);
  }, [cart.length]);
  useEffect(() => {
    if (!bukaKeranjang || wide) return;
    const lama = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = lama;
    };
  }, [bukaKeranjang, wide]);

  const price = (l: Pick<Line, "menu" | "varian">) => priceFor(kanal, l);
  const subtotal = cart.reduce((s, l) => s + price(l) * l.qty, 0);
  const [promoBusy,setPromoBusy] = useState(false);
  const voucherDipilih = useRef<string | null>(null);
  const [promoAktif, setPromoAktif] = useState<Promo[]>([]);
  const namaMenuPromo = useMemo(() => Object.fromEntries(menus.map((m) => [m.id, m.nama])), [menus]);
  const promoKey = kunciPromo(cart.map(l=>({menu_id:l.menu.id,varian_ids:l.varian.map(v=>v.id),qty:l.qty})),kanal,num(diskon),sesiId,izin.id);
  const [promoState,setPromoState] = useState<{key:string;quote:PromoQuote}|null>(null);
  // Pembayaran yang menemukan reservasi promo lepas/kedaluwarsa: minta PosPromo memesan ulang, lalu bayar otomatis sekali lagi.
  const [segarPromo, setSegarPromo] = useState(0);
  const ulangBayar = useRef<{ otorisasi?: string; simulasi: boolean; at: number; diskon: number } | null>(null);
  useEffect(()=>{setQrisBayar(null);},[promoKey]);
  const promo = promoState?.key===promoKey ? promoState.quote : null;
  // Harga coret per menu di keranjang (tampilan saja; total resmi tetap dari server).
  const aturanPromo = promo && promo.cakupan !== "transaksi" && !(promo.batas_diskon && (promo.diskon_sebelum_batas ?? 0) > promo.batas_diskon) ? promoAktif.find((p) => p.id === promo.promo_id)?.aturan ?? null : null;
  const aturanBaris = (l: Line) => aturanPromo?.find((x) => x.menu_id === l.menu.id && x.varian_ids.every((v) => l.varian.some((y) => y.id === v))) ?? null;
  const hargaSetelahPromo = (l: Line) => {
    const a = aturanBaris(l);
    return a ? hargaPromo(price(l), a.jenis, a.nilai) : null;
  };
  // Promo sebagian (kuota kurang): unit promo per baris mengikuti urutan keranjang, sisanya harga normal.
  const bagianPromo = bagiPromo(
    cart.map((l) => ({ menu_id: l.menu.id, qty: l.qty, layak: !!aturanBaris(l) })),
    promo && aturanPromo ? (promo.rincian ?? Object.fromEntries(cart.filter((l) => aturanBaris(l)).map((l) => [l.menu.id, 9999]))) : null,
  );
  const total = Math.max(subtotal - num(diskon) - (promo?.diskon??0), 0);
  // kemasan tampil sebagai satu kartu menu induk; dipilih di jendela varian
  const anakOf = useMemo(() => {
    const g = new Map<string, PosMenu[]>();
    for (const m of menus) if (m.induk_id) g.set(m.induk_id, [...(g.get(m.induk_id) ?? []), m]);
    return g;
  }, [menus]);
  const hargaTampil = (m: PosMenu) => {
    const xs = anakOf.get(m.id);
    const h = (x: PosMenu) => (OJOL.has(kanal) ? x.harga_ojol : x.harga_langsung);
    return xs?.length ? Math.min(...xs.map(h)) : h(m);
  };
  const shown = useMemo(
    () =>
      menus.filter(
        (m) =>
          !m.induk_id &&
          (!kat || m.kategori_id === kat) &&
          m.nama.toLowerCase().includes(cari.toLowerCase()),
      ),
    [menus, kat, cari],
  );

  const add = (menu: PosMenu, varian: Varian[]) => {
    const key =
      menu.id +
      ":" +
      varian
        .map((v) => v.id)
        .sort()
        .join(",");
    setCart((c) =>
      c.some((l) => l.key === key)
        ? c.map((l) => (l.key === key ? { ...l, qty: l.qty + 1 } : l))
        : [...c, { key, menu, varian, qty: 1 }],
    );
  };
  const qtyOf = (menuId: string) =>
    cart.filter((l) => l.menu.id === menuId || l.menu.induk_id === menuId).reduce((s, l) => s + l.qty, 0);
  const setQty = (key: string, d: number) =>
    setCart((c) =>
      c.flatMap((l) =>
        l.key !== key ? [l] : l.qty + d > 0 ? [{ ...l, qty: l.qty + d }] : [],
      ),
    );

  const persenDiskon = subtotal > (promo?.diskon??0) ? (num(diskon) / (subtotal-(promo?.diskon??0))) * 100 : 0;
  const subsidiPenuh = total===0 && !!promo?.subsidi;
  const sisaSplit = total - bayarList.reduce((t, b) => t + num(b.nominal), 0);
  const attempt = useRef<{
    fingerprint: string;
    id: string;
    waktu: string;
  } | null>(null);
  const reset = () => {
    attempt.current = null;
    voucherDipilih.current = null;
    setPromoState(null);
    setBukaKeranjang(false);
    setCart([]);
    setDiskon("");
    setDiterima("");
    setPelanggan("");
    setMeja("");
    setSplit(false);
    setDraftId(null);
    setBayarList([
      { metode: "tunai", nominal: "", diterima: "" },
      { metode: "qris", nominal: "", diterima: "" },
    ]);
  };
  const checkout = (otorisasi?: string, simulasi = false) => {
    if (voucherBelumSiap(voucherDipilih.current, promo)) return setErr("Voucher belum terpasang. Tunggu atau coba lagi voucher; lepas centangnya bila pelanggan ingin membayar normal.");
    if(promoBusy)return setErr("Tunggu pemeriksaan promo selesai.");
    if (promo && Date.parse(promo.sampai_at) <= Date.now()) {
      // Pesan ulang promo; bayar dilanjutkan otomatis hanya bila potongannya sama persis.
      if (!ulangBayar.current) ulangBayar.current = { otorisasi, simulasi, at: Date.now(), diskon: promo.diskon };
      setPromoState(null); setQrisBayar(null); setSegarPromo((n) => n + 1);
      return setErr("Reservasi promo diperbarui otomatis… bila potongan berubah, periksa total dan dana masuk sebelum melanjutkan.");
    }
    const waktu = new Date(
      Date.parse(izin.server_at) + Date.now() - izin.client_at,
    );
    if (
      !navigator.onLine &&
      (!izin.offlineBoleh ||
        split ||
        metode !== "tunai" ||
        draftId ||
        otorisasi || promo)
    )
      return setErr(
        "Saat offline hanya transaksi tunai biasa yang bisa disimpan. QRIS/split/draft/persetujuan membutuhkan internet.",
      );
    if (persenDiskon > batasDiskon && !otorisasi) return setMintaSpv(true);
    if (!subsidiPenuh && split && sisaSplit !== 0)
      return setErr(
        `Pembayaran split belum pas: ${sisaSplit > 0 ? "kurang" : "lebih"} ${formatRupiah(Math.abs(sisaSplit))}`,
      );
    const c: Checkout = {
      client_id: crypto.randomUUID(),
      sesi_id: sesiId,
      izin_id: izin.id,
      waktu_asli: waktu.toISOString(),
      kanal,
      tipe,
      pelanggan,
      meja,
      diskon: num(diskon),
      promo_quote: promo?.id,
      metode: subsidiPenuh?"tunai":split ? "split" : metode,
      diterima: subsidiPenuh?0:
        !split && metode === "tunai" ? num(diterima) || total : undefined,
      pembayaran: !subsidiPenuh && split
        ? bayarList
            .filter((b) => num(b.nominal) > 0)
            .map((b) => ({
              metode: b.metode,
              nominal: num(b.nominal),
              diterima:
                b.metode === "tunai"
                  ? num(b.diterima) || num(b.nominal)
                  : undefined,
            }))
        : undefined,
      otorisasi,
      draft_id: draftId ?? undefined,
      items: cart.map((l) => ({
        menu_id: l.menu.id,
        varian_ids: l.varian.map((v) => v.id),
        qty: l.qty,
      })),
    };
    const fingerprint = JSON.stringify({
      ...c,
      client_id: undefined,
      waktu_asli: undefined,
    });
    if (attempt.current?.fingerprint === fingerprint) {
      c.client_id = attempt.current.id;
      c.waktu_asli = attempt.current.waktu;
    } else
      attempt.current = { fingerprint, id: c.client_id, waktu: c.waktu_asli! };
    if (simulasi) {
      if (!qris?.simulasi || split || draftId) return setErr("Simulasi QRIS memakai pembayaran penuh, tanpa split atau draft.");
      setDemoCheckout(c);
      return;
    }
    const durableCash =
      izin.offlineBoleh &&
      !split &&
      c.metode === "tunai" &&
      !draftId &&
      !otorisasi &&
      !promo;
    const sementara = `OFF-${c.client_id.slice(0, 8).toUpperCase()}`;
    start(async () => {
      setErr("");
      try {
        if (await bacaPindahBeku())
          return setErr(
            "Perangkat sedang dipindahkan admin. Jangan membuat transaksi baru; antrean lama tetap disimpan.",
          );
      } catch {
        return setErr(
          "Penyimpanan perangkat belum dapat diperiksa. Hubungi admin sebelum melanjutkan transaksi.",
        );
      }
      // Persist before the request: a browser crash or lost response must not lose the stable ID.
      if (durableCash) {
        try {
          await simpanTertunda({
            checkout: c,
            waktu: c.waktu_asli!,
            total,
            nomorSementara: sementara,
          });
        } catch {
          return setErr(
            "Transaksi BELUM tersimpan: penyimpanan tablet gagal/penuh. Hubungi SPV.",
          );
        }
      }
      try {
        const res = await kirimCheckout(c);
        if (res.error || !res.receipt) {
          if (durableCash) await hapusTertunda(c.client_id);
          if (c.promo_quote && /reservasi promo/i.test(res.error ?? "") && !ulangBayar.current) {
            ulangBayar.current = { otorisasi, simulasi, at: Date.now(), diskon: promo?.diskon ?? 0 };
            setSegarPromo((n) => n + 1);
            return setErr("Promo disesuaikan ulang otomatis, pembayaran dilanjutkan…");
          }
          return setErr(res.error ?? "Gagal menyimpan");
        }
        if (durableCash) {
          try {
            await hapusTertunda(c.client_id);
          } catch {
            /* Safe to replay: the server already has this ID. */
          }
        }
        setQrisBayar(null);
        setReceipt({ r: res.receipt, lines: cart, kanal, metode: c.metode, bayar: bayarStruk(c) });
      } catch (e) {
        if (!galatJaringan(e)) return setErr("Gagal menyimpan transaksi.");
        // offline: simpan di perangkat, struk tetap bisa diberikan; terkirim otomatis saat online
        if (
          !izin.offlineBoleh ||
          split ||
          c.metode !== "tunai" ||
          draftId ||
          otorisasi || c.promo_quote
        )
          return setErr(
            "Transaksi ini memerlukan internet. Keranjang tetap tersimpan di layar; coba lagi saat tersambung.",
          );
        try {
          await simpanTertunda({
            checkout: c,
            waktu: c.waktu_asli!,
            total,
            nomorSementara: sementara,
          });
        } catch {
          return setErr(
            "Transaksi BELUM tersimpan: penyimpanan tablet gagal/penuh. Jangan berikan struk berhasil; hubungi SPV.",
          );
        }
        const kembali = c.pembayaran
          ? c.pembayaran.reduce(
              (t, b) =>
                t +
                (b.metode === "tunai"
                  ? (b.diterima ?? b.nominal) - b.nominal
                  : 0),
              0,
            )
          : c.metode === "tunai"
            ? (c.diterima ?? total) - total
            : 0;
        setReceipt({
          r: {
            id: c.client_id,
            nomor: 0,
            subtotal,
            diskon: num(diskon),
            total,
            kembalian: kembali,
          },
          lines: cart,
          kanal,
          metode: c.metode,
          offline: true,
        });
      }
      reset();
    });
  };
  // Lanjutkan pembayaran sekali lagi setelah promo berhasil dipesan ulang (maks 30 detik).
  useEffect(() => {
    const u = ulangBayar.current;
    if (!u) return;
    if (Date.now() - u.at > 30_000) { ulangBayar.current = null; return; }
    if (!promo || promoBusy) return;
    ulangBayar.current = null;
    // Tidak ada pembayaran diam-diam dengan nominal berbeda: potongan harus sama dengan sebelum ditolak.
    if (promo.diskon !== u.diskon) return setErr(`Potongan promo berubah menjadi ${formatRupiah(promo.diskon)}. Periksa total lalu tekan Bayar lagi.`);
    setErr("");
    checkout(u.otorisasi, u.simulasi);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [promo, promoBusy]);

  const itemsDraft = (): DraftItem[] =>
    cart.map((l) => ({
      menu_id: l.menu.id,
      varian_ids: l.varian.map((v) => v.id),
      qty: l.qty,
      nama:
        l.menu.nama +
        (l.varian.length ? ` (${namaAdditional(l.varian)})` : ""),
      harga: price(l),
    }));
  const simpanSebagaiDraft = () =>
    start(async () => {
      setErr("");
      const label =
        pelanggan ||
        (meja ? `Meja ${meja}` : "") ||
        (await minta("Beri nama atau penanda supaya mudah dicari, mis. nama pelanggan atau nomor meja. Boleh dikosongkan.", { judul: "Simpan sebagai draft", ya: "Simpan draft", placeholder: "Nama pelanggan / meja", wajib: false })) ||
        "";
      try {
        const r = await simpanDraft({
          id: draftId ?? undefined,
          label,
          kanal,
          tipe,
          pelanggan,
          meja,
          diskon: num(diskon),
          items: itemsDraft(),
          total,
        });
        if (r.error) return setErr(r.error);
        setInfo(
          `💾 Draft “${label || "tanpa nama"}” disimpan. Buka lagi dari tombol Draft saat pelanggan siap bayar.`,
        );
        reset();
      } catch {
        setErr("Simpan draft butuh internet.");
      }
    });
  const lanjutkanDraft = (d: Draft) => {
    const byId = new Map(menus.map((m) => [m.id, m]));
    const hilang: string[] = [];
    const lines: Line[] = [];
    for (const it of d.items) {
      const m = byId.get(it.menu_id);
      if (!m) {
        hilang.push(it.nama);
        continue;
      }
      const varian = pulihkanAdditional(it.varian_ids, m.varian);
      lines.push({
        key:
          m.id +
          ":" +
          varian
            .map((v) => v.id)
            .sort()
            .join(","),
        menu: m,
        varian,
        qty: it.qty,
      });
    }
    setCart(lines);
    pilihKanal(d.kanal);
    setTipe(d.tipe);
    setPelanggan(d.pelanggan ?? "");
    setMeja(d.meja ?? "");
    setDiskon(d.diskon ? String(d.diskon) : "");
    setDraftId(d.id);
    setLihatDraft(false);
    setInfo(
      hilang.length
        ? `⚠️ Menu tidak tersedia lagi dan dilewati: ${hilang.join(", ")}`
        : `Melanjutkan draft “${d.label ?? "tanpa nama"}”.`,
    );
  };
  const batalkanDraft = async (d: Draft) => {
    const alasan = (await minta(
      `Batalkan draft “${d.label ?? "tanpa nama"}”? Tulis alasannya:`,
    ));
    if (!alasan?.trim()) return;
    start(async () => {
      const r = await batalDraft(d.id, alasan);
      if (r.error) setErr(r.error);
      else if (draftId === d.id) reset();
    });
  };

  // Non-tunai: bila ada bagian QRIS, tampilkan QR dulu (setelah cek diskon/split/online), baru simpan saat dana masuk.
  const mulaiBayar = (otorisasi?: string) => {
    if (voucherBelumSiap(voucherDipilih.current, promo)) return setErr("Voucher belum terpasang. Tunggu atau coba lagi voucher; lepas centangnya bila pelanggan ingin membayar normal.");
    if(promoBusy)return setErr("Tunggu pemeriksaan promo selesai.");
    if (promo && Date.parse(promo.sampai_at)<=Date.now()) {
      setPromoState(null); setQrisBayar(null); setSegarPromo((n) => n + 1);
      return setErr("Reservasi promo diperbarui otomatis. Periksa total lalu tekan Bayar lagi.");
    }
    if (promo && !navigator.onLine) return setErr("Promo membutuhkan internet.");
    if(subsidiPenuh)return checkout(otorisasi);
    const nominalQris = split
      ? bayarList.filter((b) => b.metode === "qris").reduce((t, b) => t + num(b.nominal), 0)
      : metode === "qris"
        ? total
        : 0;
    if (nominalQris <= 0) return checkout(otorisasi);
    setErr("");
    if (persenDiskon > batasDiskon && !otorisasi) return setMintaSpv(true);
    if (!subsidiPenuh && split && sisaSplit !== 0)
      return setErr(`Pembayaran split belum pas: ${sisaSplit > 0 ? "kurang" : "lebih"} ${formatRupiah(Math.abs(sisaSplit))}`);
    if (!qris) return setErr("QRIS outlet belum diatur (Pengaturan → QRIS Outlet). Pilih metode lain.");
    if (!navigator.onLine) return setErr("QRIS membutuhkan internet. Gunakan tunai saat offline.");
    if (qris.mode === "dinamis") void siapkanSuaraQris().catch(() => {});
    if (qris.simulasi && qris.mode === "dinamis") return checkout(otorisasi, true);
    setQrisBayar({ nominal: nominalQris, otorisasi });
  };

  const chip = (active: boolean) =>
    `rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${active ? "bg-matur-500 text-white shadow-sm" : "bg-matur-50 text-kopi-700 hover:bg-matur-100"}`;
  // tampilan saja: warna & ikon per kategori, jumlah menu per kategori (kategori & menu tidak diubah)
  const gayaKat = (id: string | null) => {
    const i = id ? kategori.findIndex((k) => k.id === id) : -1;
    return i < 0 ? WARNA_KAT[WARNA_KAT.length - 1] : WARNA_KAT[i % (WARNA_KAT.length - 1)];
  };
  const namaKat = new Map(kategori.map((k) => [k.id, k.nama]));
  const jumlahKat = new Map<string, number>();
  for (const m of menus) if (!m.induk_id && m.kategori_id) jumlahKat.set(m.kategori_id, (jumlahKat.get(m.kategori_id) ?? 0) + 1);
  const jumlahSemua = menus.filter((m) => !m.induk_id).length;
  const chipKat = (active: boolean) =>
    `flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-sm font-semibold transition-colors ${active ? "border-matur-500 bg-matur-500 text-white shadow-sm" : "border-matur-200 bg-white text-kopi-700 hover:border-matur-400"}`;
  const angkaKat = (active: boolean) =>
    `rounded-full px-1.5 text-[11px] font-bold tabular-nums ${active ? "bg-white/25 text-white" : "bg-matur-50 text-stone-500"}`;

  return (
    <div ref={workspaceRef} data-wide={wide ? "true" : undefined} className="pos-workspace grid gap-4">
      <section className={`pos-menu-pane min-w-0 space-y-3 ${cart.length ? "pb-24" : ""}`} aria-label="Daftar menu">
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-matur-50 px-3 py-1.5 text-sm">
          <span className="mr-auto min-w-0 truncate">
            👤 Operator: <b>{kasir}</b>
          </span>
          <OmzetKasir segarkan={receipt} />
          <Link
            href="/kasir/shift"
            className="rounded-lg border border-matur-300 bg-white px-2.5 py-1 text-xs font-semibold text-kopi-700"
          >
            Hitung / tutup kas tim
          </Link>
        </div>
        <div className="pos-campaign-zone"><KotakPromoKasir segarkan={receipt} menuNames={namaMenuPromo} onList={setPromoAktif} /></div>
        <div className="space-y-2">
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" aria-hidden>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14M20 20l-4-4" /></svg>
            </span>
            <input
              value={cari}
              onChange={(e) => setCari(e.target.value)}
              placeholder="Cari menu…"
              type="search"
              className="w-full rounded-xl border border-matur-200 bg-white py-2.5 pl-10 pr-3 outline-none focus:border-matur-500 focus:ring-2 focus:ring-matur-100"
            />
          </div>
          <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 [scrollbar-width:thin] sm:-mx-4 sm:px-4 lg:mx-0 lg:px-0" role="tablist" aria-label="Kategori menu">
            <button onClick={() => setKat(null)} className={chipKat(!kat)} role="tab" aria-selected={!kat}>
              <span aria-hidden>🍽️</span> Semua <span className={angkaKat(!kat)}>{jumlahSemua}</span>
            </button>
            {kategori.filter((k) => (jumlahKat.get(k.id) ?? 0) > 0).map((k) => (
              <button
                key={k.id}
                onClick={() => setKat(k.id)}
                className={chipKat(kat === k.id)}
                role="tab"
                aria-selected={kat === k.id}
              >
                <span aria-hidden>{ikonKat(k.nama)}</span> {k.nama}
                <span className={angkaKat(kat === k.id)}>{jumlahKat.get(k.id) ?? 0}</span>
              </button>
            ))}
          </div>
        </div>
        {menus.length === 0 && (
          <p className="py-10 text-center text-stone-400">
            Belum ada menu. Tambahkan di Data Master → Menu.
          </p>
        )}
        {menus.length > 0 && shown.length === 0 && (
          <p className="py-10 text-center text-sm text-stone-400">Menu tidak ditemukan.</p>
        )}
        <div className="pos-menu-grid grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-2.5 md:grid-cols-4 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
          {shown.map((m) => {
            const q = qtyOf(m.id);
            const kemasan = anakOf.get(m.id);
            const nmKat = m.kategori_id ? namaKat.get(m.kategori_id) ?? "" : "";
            return (
              <button
                key={m.id}
                onClick={() => (m.varian.length || kemasan?.length ? setPicking(m) : add(m, []))}
                className={`relative flex flex-col overflow-hidden rounded-xl border bg-white text-left shadow-sm transition hover:shadow active:scale-[0.97] ${q > 0 ? "border-matur-500 ring-2 ring-matur-200" : "border-matur-200"}`}
              >
                {m.foto_url ? (
                  // eslint-disable-next-line @next/next/no-img-element -- foto menu dari aset/Storage
                  <img src={m.foto_url} alt="" loading="lazy" className="aspect-[16/10] w-full bg-matur-50 object-cover" />
                ) : (
                  <div className={`h-1.5 w-full bg-gradient-to-r ${gayaKat(m.kategori_id)}`} aria-hidden />
                )}
                {q > 0 && (
                  <span className="absolute right-1.5 top-1.5 grid min-w-6 place-items-center rounded-full bg-matur-500 px-1.5 py-0.5 text-xs font-bold text-white shadow">
                    {q}
                  </span>
                )}
                <div className="flex flex-1 flex-col gap-1 p-2.5">
                  {!m.foto_url && (
                    <span className={`grid size-8 place-items-center rounded-lg bg-gradient-to-br text-base ${gayaKat(m.kategori_id)}`} aria-hidden>
                      {ikonKat(nmKat)}
                    </span>
                  )}
                  <p className="line-clamp-2 min-h-[2.5em] text-[13px] font-semibold leading-tight text-kopi-900">{m.nama}</p>
                  <p className="mt-auto text-sm font-extrabold text-matur-700 tabular-nums">
                    {kemasan?.length ? <span className="text-[10px] font-medium text-stone-500">mulai </span> : null}
                    {formatRupiah(hargaTampil(m))}
                  </p>
                  {!!kemasan?.length && (
                    <p className="truncate text-[10px] text-stone-500">{kemasan.map((x) => x.kemasan).join(" · ")}</p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {cart.length > 0 && !bukaKeranjang && (
        <div className="pos-cart-launcher fixed inset-x-0 bottom-0 z-40 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={() => setBukaKeranjang(true)}
            className="mx-auto flex w-full max-w-xl items-center gap-3 rounded-2xl bg-kopi-900 px-4 py-3 text-left text-white shadow-2xl ring-1 ring-black/10 active:scale-[0.98]"
            aria-label={`Keranjang ${jumlahItem} item, total ${formatRupiah(total)}. Lihat dan bayar`}
          >
            <span key={jumlahItem} className="relative grid size-10 shrink-0 place-items-center rounded-xl bg-white/15 text-xl [animation:pos-pop_.35s_ease-out]">
              🛒
              <span className="absolute -right-1.5 -top-1.5 grid min-w-5 place-items-center rounded-full bg-matur-500 px-1 text-[11px] font-bold">
                {jumlahItem}
              </span>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs opacity-75">{jumlahItem} item · {cart.length} menu</span>
              <span className="block text-lg font-extrabold tabular-nums">{formatRupiah(total)}</span>
            </span>
            <span className="rounded-xl bg-matur-500 px-4 py-2.5 text-sm font-bold shadow">Lihat &amp; Bayar ›</span>
          </button>
        </div>
      )}
      {bukaKeranjang && (
        <div className="pos-cart-backdrop fixed inset-0 z-40 bg-black/40" onClick={() => setBukaKeranjang(false)} aria-hidden />
      )}
      <aside
        aria-label="Pesanan dan pembayaran"
        className={`pos-order-pane ${bukaKeranjang ? "fixed inset-x-0 bottom-0 z-50 max-h-[90dvh] overflow-y-auto overscroll-contain rounded-t-3xl px-4 pt-2 shadow-2xl [animation:pos-naik_.25s_ease-out]" : "hidden"} space-y-3 border border-matur-200 bg-white`}
      >
        <div ref={orderBodyRef} className="pos-order-body space-y-3">
        <div className="pos-mobile-order-heading sticky top-0 z-10 -mx-4 bg-white px-4 pb-1 pt-1">
          <div className="mx-auto mb-2 h-1.5 w-12 rounded-full bg-stone-300" aria-hidden />
          <div className="flex items-center justify-between">
            <p className="text-lg font-bold text-kopi-900">🛒 Keranjang · {jumlahItem} item</p>
            <button
              type="button"
              onClick={() => setBukaKeranjang(false)}
              className="rounded-xl border border-stone-200 px-3 py-1.5 text-sm font-semibold text-stone-600"
            >
              + Tambah menu
            </button>
          </div>
        </div>
        <div className="pos-tablet-only flex items-center justify-between gap-2"><h2 className="font-bold text-kopi-900">Pesanan</h2><span className="text-xs text-stone-500">{jumlahItem} item · {cart.length} menu</span></div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setLihatDraft(true)}
            className="rounded-lg border border-matur-300 px-3 py-1.5 text-sm font-semibold text-matur-700"
          >
            📋 Draft{" "}
            {drafts.length > 0 && (
              <span className="ml-1 rounded-full bg-matur-500 px-1.5 text-xs text-white">
                {drafts.length}
              </span>
            )}
          </button>
          {draftId && (
            <span className="truncate text-xs text-amber-700">
              ✏️ dari draft ·{" "}
              <button onClick={reset} className="underline">
                lepas
              </button>
            </span>
          )}
        </div>
        {info && (
          <p
            className="rounded-lg bg-matur-50 px-3 py-2 text-xs text-kopi-900"
            onClick={() => setInfo("")}
          >
            {info}
          </p>
        )}
        <details className="pos-order-options" open={!wide || orderOptions}>
          <summary className="pos-tablet-only cursor-pointer rounded-xl bg-matur-50 px-3 py-2 text-xs font-semibold text-kopi-700" onClick={(e) => { e.preventDefault(); setOrderOptions(!orderOptions); }}>Pengaturan pesanan · {KANAL.find(([id]) => id === kanal)?.[1]} · {tipe === "dine_in" ? "Dine-in" : "Take away"}{pelanggan ? ` · ${pelanggan}` : ""} ▾</summary>
          <div className="space-y-3">
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">Kanal penjualan</p>
          <div className="grid grid-cols-4 gap-1" role="group" aria-label="Kanal penjualan">
            {KANAL.map(([k, l]) => (
              <button
                key={k}
                onClick={() => pilihKanal(k)}
                className={`truncate rounded-lg px-1 py-1.5 text-xs font-semibold transition-colors ${kanal === k ? "bg-matur-500 text-white shadow-sm" : "bg-matur-50 text-kopi-700 hover:bg-matur-100"}`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-matur-50 p-1" role="group" aria-label="Tipe pesanan">
          <button
            onClick={() => setTipe("dine_in")}
            className={`rounded-lg py-1.5 text-sm font-semibold transition-colors ${tipe === "dine_in" ? "bg-white text-kopi-900 shadow-sm ring-1 ring-matur-200" : "text-stone-500"}`}
          >
            🍽️ Dine-in
          </button>
          <button
            onClick={() => setTipe("take_away")}
            className={`rounded-lg py-1.5 text-sm font-semibold transition-colors ${tipe === "take_away" ? "bg-white text-kopi-900 shadow-sm ring-1 ring-matur-200" : "text-stone-500"}`}
          >
            🥡 Take away
          </button>
        </div>
        {/* tanpa nomor meja: pesanan dipanggil lewat nomor antrean otomatis (alarm), diambil atau diantar */}
        <input
          value={pelanggan}
          onChange={(e) => setPelanggan(e.target.value)}
          placeholder="Nama pelanggan (opsional)"
          className="w-full rounded-lg border border-matur-200 px-3 py-2 text-sm outline-none focus:border-matur-500 focus:ring-2 focus:ring-matur-100"
        />

          </div>
        </details>
        <div className="flex items-center justify-between border-t border-matur-100 pt-2">
          <p className="text-sm font-bold text-kopi-900">Pesanan</p>
          <p className="text-xs font-semibold text-stone-500">{jumlahItem} item · {cart.length} menu</p>
        </div>
        <ul className="pos-cart-items divide-y divide-matur-100">
          {cart.length === 0 && (
            <li className="py-6 text-center text-sm text-stone-400">
              Keranjang kosong
            </li>
          )}
          {cart.map((l, iBaris) => (
            <li key={l.key} className="flex items-center gap-2 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{l.menu.nama}</p>
                {l.varian.length > 0 && (
                  <p className="truncate text-xs text-stone-500">
                    {namaAdditional(l.varian)}
                  </p>
                )}
              </div>
              <button
                onClick={() => setQty(l.key, -1)}
                className="size-9 rounded-full bg-matur-50 text-lg font-bold text-kopi-900 active:bg-matur-200"
              >
                −
              </button>
              <span className="w-5 text-center">{l.qty}</span>
              <button
                onClick={() => setQty(l.key, 1)}
                className="size-9 rounded-full bg-matur-50 text-lg font-bold text-kopi-900 active:bg-matur-200"
              >
                +
              </button>
              {(() => {
                const akhir = hargaSetelahPromo(l);
                const b = bagianPromo[iBaris] ?? { promo: 0, normal: l.qty };
                if (akhir === null || akhir >= price(l)) return <span className="w-20 text-right tabular-nums">{formatRupiah(price(l) * l.qty)}</span>;
                if (!b.promo) return (
                  <span className="w-24 text-right tabular-nums leading-tight">
                    <span className="block">{formatRupiah(price(l) * l.qty)}</span>
                    <span className="mt-0.5 inline-block rounded-full bg-stone-100 px-1.5 text-[10px] font-bold text-stone-600">harga normal · kuota habis</span>
                  </span>
                );
                return (
                  <span className="w-24 text-right tabular-nums leading-tight">
                    <span className="block text-[11px] text-stone-400 line-through">{formatRupiah(price(l) * l.qty)}</span>
                    <span className="block font-bold text-matur-700">{formatRupiah(akhir * b.promo + price(l) * b.normal)}</span>
                    {b.normal ? (
                      <span className="mt-0.5 inline-flex overflow-hidden rounded-full text-[10px] font-bold">
                        <span className="bg-matur-100 px-1.5 text-matur-800">🏷️ {b.promo} promo</span>
                        <span className="bg-stone-100 px-1.5 text-stone-600">{b.normal} normal</span>
                      </span>
                    ) : (
                      <span className="mt-0.5 inline-block rounded-full bg-matur-100 px-1.5 text-[10px] font-bold text-matur-800">🏷️ promo</span>
                    )}
                  </span>
                );
              })()}
            </li>
          ))}
        </ul>

        <details className="pos-promo-options" open={!wide || promoOptions}>
          <summary className="pos-tablet-only cursor-pointer rounded-xl bg-matur-50 px-3 py-2 text-xs font-semibold text-kopi-700" onClick={(e) => { e.preventDefault(); setPromoOptions(!promoOptions); }}>{promo ? `${promo.nama} · −${formatRupiah(promo.diskon)}` : "Promo, voucher & diskon"} ▾</summary>
        <div className="space-y-1 rounded-xl bg-matur-50/70 p-3 text-sm">
          <Row label="Subtotal" value={formatRupiah(subtotal)} />
          {bisaBayar && <PosPromo onVoucher={(id)=>{voucherDipilih.current=id;ulangBayar.current=null;setQrisBayar(null);}} awal={promoAktif} segar={segarPromo} menuNames={namaMenuPromo} onBusy={setPromoBusy} disabled={pending || !!demoCheckout || !!receipt} subtotal={subtotal} sesiId={sesiId} izinId={izin.id} kanal={kanal} diskon={num(diskon)} items={cart.map(l=>({menu_id:l.menu.id,varian_ids:l.varian.map(v=>v.id),qty:l.qty}))} onQuote={(q,k)=>{setPromoState(q?{key:k,quote:q}:null);setQrisBayar(null);}} />}
          {promo && <Row label={promo.subsidi?`${promo.nama_subsidi??"Subsidi"}`:`Promo: ${promo.nama}`} value={formatRupiah(-promo.diskon)} /> }
          <label className="flex items-center justify-between">
            Diskon manual (Rp)
            <input
              value={diskon}
              onChange={(e) => setDiskon(e.target.value)}
              inputMode="numeric"
              className="w-28 rounded-lg border border-matur-200 bg-white px-2 py-1 text-right"
            />
          </label>
          <div className="flex items-baseline justify-between border-t border-matur-200 pt-1.5">
            <span className="font-bold text-kopi-900">Total</span>
            <span className="text-2xl font-extrabold text-kopi-900 tabular-nums">{formatRupiah(total)}</span>
          </div>
        </div>
        </details>
        {subsidiPenuh?<p className="rounded-xl bg-green-50 p-3 text-sm text-green-800">Gratis untuk pelanggan · ditanggung {promo?.nama_subsidi??"subsidi kantor"}. Tidak menerima uang pelanggan.</p>:<>
        <div className="pos-original-methods space-y-1.5" role="group" aria-label="Metode pembayaran">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">Metode bayar</p>
          {!split && (
            <div className="grid grid-cols-4 gap-1">
              {METODE.map(([k, l]) => (
                <button
                  disabled={!antrean.online && k !== "tunai"}
                  key={k}
                  onClick={() => setMetode(k)}
                  className={`flex flex-col items-center gap-0.5 rounded-xl border px-1 py-2 text-[11px] font-semibold leading-tight transition-colors disabled:opacity-40 ${metode === k ? "border-matur-500 bg-matur-500 text-white shadow-sm" : "border-matur-200 bg-white text-kopi-700 hover:border-matur-400"}`}
                >
                  <span className="text-lg leading-none" aria-hidden>{IKON_METODE[k] ?? "💰"}</span>
                  <span className="max-w-full truncate">{l}</span>
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center gap-1">
            {!split && <button type="button" disabled={!antrean.online} onClick={() => setMetode(metodePlatform(kanal) ? kanal : "grabfood")} className={`${chip(metodePlatform(metode))} disabled:opacity-40`}>🛵 Platform Online</button>}
            <button
              disabled={!antrean.online}
              onClick={() => setSplit(!split)}
              className={`${chip(split)} ml-auto disabled:opacity-40`}
            >
              {split ? "✕ Satu metode" : "➗ Split bayar"}
            </button>
          </div>
        </div>
        {!split && metodePlatform(metode) && <div className="space-y-1 rounded-xl bg-matur-50 p-3">
          <label className="block text-sm font-semibold">Pembayaran melalui platform<select aria-label="Platform pembayaran" disabled={!antrean.online} value={metode} onChange={e => setMetode(e.target.value)} className="mt-1 w-full rounded-lg border border-matur-300 bg-white px-3 py-2 text-sm">{METODE_PLATFORM.map(([kode, nama]) => <option key={kode} value={kode}>{nama}</option>)}</select></label>
          <p className="text-xs text-stone-600">Konfirmasi pesanan sudah dibayar di platform. Dana dicatat pada platform, bukan uang tunai di laci. Potongan dan pencairan platform dicatat terpisah.</p>
        </div>}
        {(split ? bayarList.some((b) => b.metode === "qris" && num(b.nominal) > 0) : metode === "qris" && total > 0) && (
          <p className={`rounded-xl px-3 py-2 text-xs font-semibold ${qris ? "bg-sky-50 text-sky-800" : "bg-amber-50 text-amber-800"}`}>
            {qris ? "📱 QR muncul setelah klik Bayar. Selesaikan setelah dana masuk." : "⚠️ QRIS outlet belum diatur (Pengaturan → QRIS Outlet)."}
          </p>
        )}
        {split && (
          <div ref={splitPanelRef} className="space-y-1.5 rounded-xl bg-matur-50 p-2 text-sm" aria-label="Rincian split pembayaran">
            {bayarList.map((b, i) => (
              <div key={i} className="flex flex-wrap items-center gap-1">
                <select
                  value={b.metode}
                  onChange={(e) =>
                    setBayarList(
                      bayarList.map((x, j) =>
                        j === i ? { ...x, metode: e.target.value } : x,
                      ),
                    )
                  }
                  className="rounded-lg border bg-white px-2 py-1"
                >
                  <optgroup label="Pembayaran langsung">{METODE.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</optgroup>
                  <optgroup label="Platform Online">{METODE_PLATFORM.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</optgroup>
                </select>
                <input
                  value={b.nominal}
                  onChange={(e) =>
                    setBayarList(
                      bayarList.map((x, j) =>
                        j === i ? { ...x, nominal: e.target.value } : x,
                      ),
                    )
                  }
                  onFocus={() =>
                    !b.nominal &&
                    sisaSplit > 0 &&
                    setBayarList(
                      bayarList.map((x, j) =>
                        j === i ? { ...x, nominal: String(sisaSplit) } : x,
                      ),
                    )
                  }
                  inputMode="numeric"
                  placeholder="nominal"
                  className="w-24 flex-1 rounded-lg border bg-white px-2 py-1 text-right"
                />
                {b.metode === "tunai" && (
                  <input
                    value={b.diterima}
                    onChange={(e) =>
                      setBayarList(
                        bayarList.map((x, j) =>
                          j === i ? { ...x, diterima: e.target.value } : x,
                        ),
                      )
                    }
                    inputMode="numeric"
                    placeholder="diterima"
                    className="w-24 rounded-lg border bg-white px-2 py-1 text-right"
                  />
                )}
                {bayarList.length > 2 && (
                  <button
                    onClick={() =>
                      setBayarList(bayarList.filter((_, j) => j !== i))
                    }
                    className="px-1 text-red-600"
                  >
                    ✕
                  </button>
                )}
              </div>
            ))}
            <div className="flex items-center justify-between text-xs">
              <button
                onClick={() =>
                  setBayarList([
                    ...bayarList,
                    { metode: "debit", nominal: "", diterima: "" },
                  ])
                }
                className="font-semibold text-matur-700"
              >
                + metode lain
              </button>
              <span
                className={
                  sisaSplit === 0
                    ? "font-semibold text-green-700"
                    : "text-amber-700"
                }
              >
                {sisaSplit === 0 ? "✓ pas" : `sisa ${formatRupiah(sisaSplit)}`}
              </span>
            </div>
          </div>
        )}
        </>}
        {persenDiskon > batasDiskon && (
          <p className="text-xs text-amber-700">
            Diskon {Math.round(persenDiskon)}% melebihi batas {batasDiskon}% —
            perlu PIN SPV saat bayar.
          </p>
        )}
        {antrean.jumlah > 0 && (
          <p className="flex items-center justify-between rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <span>📴 {antrean.jumlah} transaksi offline menunggu terkirim</span>
            <button
              disabled={antrean.kirim}
              onClick={antrean.kirimSemua}
              className="font-semibold underline"
            >
              {antrean.kirim ? "mengirim…" : "kirim sekarang"}
            </button>
          </p>
        )}
        {err && (
          <p className="pos-body-error rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {err}
          </p>
        )}
        </div>
        <div className="pos-pay-footer sticky bottom-0 -mx-4 space-y-2 border-t border-matur-100 bg-white px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
          <div className="pos-tablet-only space-y-1">
            <div className="flex items-baseline justify-between gap-2"><span className="text-sm font-bold text-kopi-900">Total</span><strong className="text-2xl tabular-nums text-kopi-900" data-pos-total>{formatRupiah(total)}</strong></div>
            <p className="text-[11px] text-stone-500">Subtotal {formatRupiah(subtotal)}{subtotal !== total ? ` · potongan ${formatRupiah(subtotal-total)}` : ""}</p>
          </div>
          {bisaBayar && !subsidiPenuh && <div className="pos-tablet-only space-y-2">
            {!split && <div className="grid grid-cols-4 gap-1" role="group" aria-label="Metode bayar cepat">{METODE.map(([k,l]) => <button type="button" key={k} disabled={pending || !antrean.online && k !== "tunai"} onClick={() => setMetode(k)} aria-pressed={metode === k} className={`min-h-11 rounded-xl border px-1 py-1 text-[11px] font-semibold disabled:opacity-40 ${metode === k ? "border-matur-500 bg-matur-500 text-white" : "border-matur-200 bg-white text-kopi-700"}`}><span className="block text-base" aria-hidden>{IKON_METODE[k]}</span>{l}</button>)}</div>}
            <div className="flex items-center gap-2">
              {!split ? <select aria-label="Platform pembayaran cepat" disabled={pending || !antrean.online} value={metodePlatform(metode) ? metode : ""} onChange={(e) => setMetode(e.target.value)} className="min-h-9 min-w-0 flex-1 rounded-lg border border-matur-200 bg-white px-2 text-xs"><option value="" disabled>Platform Online…</option>{METODE_PLATFORM.map(([id,nama]) => <option key={id} value={id}>{nama}</option>)}</select> : <button type="button" className="min-h-9 flex-1 text-left text-xs font-semibold text-matur-700" onClick={() => { const body=orderBodyRef.current, panel=splitPanelRef.current; if(body && panel) body.scrollTop += panel.getBoundingClientRect().top-body.getBoundingClientRect().top; }}>Lihat rincian split ↑</button>}
              <button type="button" disabled={pending || !antrean.online} className="min-h-9 shrink-0 rounded-lg border border-matur-200 px-2 text-xs font-semibold text-kopi-700" onClick={() => { setSplit(!split); if(!split) requestAnimationFrame(() => { const body=orderBodyRef.current,panel=splitPanelRef.current; if(body && panel) body.scrollTop += panel.getBoundingClientRect().top-body.getBoundingClientRect().top; }); }}>{split ? "Satu metode" : "Split bayar"}</button>
            </div>
          </div>}
          {err && <p role="alert" className="pos-tablet-only max-h-16 overflow-y-auto rounded-lg bg-red-50 px-2 py-1 text-xs text-red-700">{err}</p>}
          <div className="pos-pay-actions space-y-2">
        <button
          disabled={pending || cart.length === 0 || !antrean.online}
          onClick={simpanSebagaiDraft}
          className="w-full rounded-xl border-2 border-matur-300 py-2 text-sm font-semibold text-matur-700 disabled:opacity-40"
        >
          <span className="pos-mobile-label">💾 {draftId ? "Perbarui draft" : "Simpan sebagai draft (bayar nanti)"}</span><span className="pos-tablet-only">💾 {draftId ? "Perbarui draft" : "Draft"}</span>
        </button>
        {bisaBayar ? (
          <button
            disabled={pending || promoBusy || cart.length === 0}
            onClick={() => {
              if(total===0 && promo?.subsidi){mulaiBayar();return;}
              // tunai: pop-up uang diterima + kembalian, tidak perlu scroll
              if (!split && metode === "tunai") {
                setErr("");
                setDiterima("");
                setBayarTunai(true);
              } else mulaiBayar();
            }}
            className="w-full rounded-xl bg-matur-500 py-3.5 text-lg font-extrabold text-white shadow-md shadow-matur-500/30 transition hover:bg-matur-600 active:scale-[0.99] disabled:opacity-50 disabled:shadow-none"
          >
            {pending ? "Menyimpan…" : total===0&&promo?.subsidi?"Selesaikan · Subsidi Penuh":`Bayar ${formatRupiah(total)}`}
          </button>
        ) : (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-center text-sm text-amber-800">
            Operator tanpa akses kasir: simpan sebagai draft, lalu anggota
            dengan akses kasir membuka PIN untuk menerima pembayaran.
          </p>
        )}
          </div>
        </div>
      </aside>

      {bayarTunai && (
        <BayarTunai
          total={total}
          diterima={diterima}
          setDiterima={setDiterima}
          pending={pending}
          onBatal={() => setBayarTunai(false)}
          onSelesai={() => {
            setBayarTunai(false);
            checkout();
          }}
        />
      )}

      {picking && (
        <VariantPicker
          menu={picking}
          kemasan={anakOf.get(picking.id) ?? []}
          harga={(x) => (OJOL.has(kanal) ? x.harga_ojol : x.harga_langsung)}
          onCancel={() => setPicking(null)}
          onPick={(m, v) => (add(m, v), setPicking(null))}
        />
      )}
      {lihatDraft && (
        <Modal title="📋 Pesanan draft">
          <p className="mb-2 text-xs text-stone-500">
            Pesanan yang disimpan dulu dan belum dibayar. Semua draft tercatat
            (siapa membuat, diatau dibatalkan beserta alasannya).
          </p>
          <ul className="max-h-[55vh] divide-y overflow-y-auto">
            {drafts.length === 0 && (
              <li className="py-6 text-center text-sm text-stone-400">
                Tidak ada draft.
              </li>
            )}
            {drafts.map((d) => (
              <li key={d.id} className="py-2 text-sm">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{d.label ?? "Tanpa nama"}</p>
                    <p className="truncate text-xs text-stone-500">
                      {d.items.map((i) => `${i.qty}× ${i.nama}`).join(", ")}
                    </p>
                    <p className="text-[11px] text-stone-400">
                      {new Date(d.created_at).toLocaleString("id-ID", {
                        day: "2-digit",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}{" "}
                      · oleh {d.nama_pembuat ?? "-"}
                    </p>
                  </div>
                  <b className="tabular-nums">{formatRupiah(d.total)}</b>
                </div>
                <div className="mt-1 flex justify-end gap-3 text-xs font-semibold">
                  <button
                    onClick={() => batalkanDraft(d)}
                    className="text-red-600"
                  >
                    Batalkan
                  </button>
                  <button
                    onClick={() => lanjutkanDraft(d)}
                    className="text-matur-700"
                  >
                    Lanjutkan & bayar →
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <div className="mt-3 text-right">
            <button
              onClick={() => setLihatDraft(false)}
              className="rounded-lg border px-4 py-2 text-sm"
            >
              Tutup
            </button>
          </div>
        </Modal>
      )}
      {qris?.simulasi && <p className="my-3 text-center text-sm"><Link href="/kasir/qris-demo" className="font-semibold text-matur-700 underline">Riwayat QR simulasi Outlet Demo ↗</Link></p>}
      {demoCheckout && !receipt && <QrisDemoDialog checkout={demoCheckout} onClose={() => { setDemoCheckout(null); attempt.current = null; }} onPaid={(r) => { setDemoReceipt(true); setReceipt({r: {...r,kembalian:0}, demoLines:r.lines, lines: cart, kanal: demoCheckout.kanal, metode: "qris", bayar: undefined}); setDemoCheckout(null); }} />}
      {qrisBayar && qris && !receipt && (
        <Modal title="Bayar dengan QRIS">
          <div className="space-y-2 text-center">
            <QrisTampil q={qris} nominal={qrisBayar.nominal} ukuran={300} />
            {qris.nama && <p className="font-semibold">{qris.nama}</p>}
            <p className="text-3xl font-bold tabular-nums">{formatRupiah(qrisBayar.nominal)}</p>
            {split && <p className="text-xs text-stone-500">Bagian QRIS dari total {formatRupiah(total)}</p>}
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {qris.mode === "dinamis"
                ? "Menunggu konfigurasi penyedia. Pembayaran QRIS belum dapat diproses."
                : "Minta pelanggan mengetik nominal di atas. Cek notifikasi dana masuk di HP merchant sebelum menyelesaikan."}
            </p>
            {err && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
          </div>
          <div className="mt-4 flex gap-2">
            <button
              disabled={pending}
              onClick={() => setQrisBayar(null)}
              className="rounded-xl border px-4 py-3 text-sm font-semibold text-stone-700 disabled:opacity-50"
            >
              Batal
            </button>
            <button
              disabled={pending || qris.mode === "dinamis"}
              onClick={() => checkout(qrisBayar.otorisasi)}
              className="flex-1 rounded-xl bg-emerald-600 py-3 text-base font-bold text-white disabled:opacity-50"
            >
              {pending ? "Menyimpan…" : "✅ Dana masuk, selesaikan"}
            </button>
          </div>
        </Modal>
      )}
      {receipt && (pakaiFeedbackQrisDinamis(qris?.mode, receipt) && qrisSuccessReady !== receipt.r.id ?
        <QrisPaymentSuccess paymentId={receipt.r.id} nominal={receipt.r.total} simulasi={demoReceipt} onComplete={() => setQrisSuccessReady(receipt.r.id)} /> :
        <ReceiptDialog
          {...receipt}
          testing={demoReceipt}
          autoPrint
          lines={receipt.demoLines ?? receipt.lines.map((l) => ({ key: l.key, nama: l.menu.nama + (l.varian.length ? ` (${namaAdditional(l.varian)})` : ""), qty: l.qty, total: priceFor(receipt.kanal, l) * l.qty }))}
          outletNama={outletNama}
          kasir={kasir}
          struk={struk}
          onClose={() => {setReceipt(null);if(demoReceipt)reset();setDemoReceipt(false);}}
        />
      )}
      {mintaSpv && (
        <PinSpv
          judul={`Setujui diskon ${Math.round(persenDiskon)}%`}
          onBatal={() => setMintaSpv(false)}
          onOk={async (login, pin) => {
            const r = await izinDiskonSpv(login, pin, persenDiskon);
            if (r.error) return r.error;
            setMintaSpv(false);
            mulaiBayar(r.otorisasi);
            return null;
          }}
        />
      )}
    </div>
  );
}

/** Dialog persetujuan SPV di perangkat kasir: kode staf + PIN (atau email + password). Sesi kasir tidak berubah. */
export function PinSpv({
  judul,
  keterangan,
  onOk,
  onBatal,
}: {
  judul: string;
  keterangan?: React.ReactNode;
  onOk: (login: string, pin: string) => Promise<string | null>;
  onBatal: () => void;
}) {
  const [login, setLogin] = useState("");
  const [pin, setPin] = useState("");
  const [err, setErr] = useState("");
  const [pending, start] = useTransition();
  return (
    <Modal title={`🔐 ${judul}`}>
      {keterangan}
      <p className="mb-3 text-sm text-stone-500">
        Minta SPV memasukkan kode staf & PIN (atau email & password).
      </p>
      <div className="space-y-2">
        <input
          value={login}
          onChange={(e) => setLogin(e.target.value)}
          placeholder="Kode staf / email SPV"
          autoCapitalize="none"
          className="w-full rounded-lg border px-3 py-2"
        />
        <input
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          type="password"
          inputMode={login.includes("@") ? "text" : "numeric"}
          placeholder="PIN / password"
          className="w-full rounded-lg border px-3 py-2"
        />
      </div>
      {err && <p className="mt-2 text-sm text-red-600">{err}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button
          onClick={onBatal}
          className="rounded-lg border px-4 py-2 text-sm"
        >
          Batal
        </button>
        <button
          disabled={pending || !login || !pin}
          onClick={() =>
            start(async () => setErr((await onOk(login, pin)) ?? ""))
          }
          className="rounded-lg bg-kopi-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {pending ? "Memeriksa…" : "Setujui"}
        </button>
      </div>
    </Modal>
  );
}

function Row({
  label,
  value,
  bold,
}: {
  label: string;
  value: string;
  bold?: boolean;
}) {
  return (
    <div
      className={`flex justify-between ${bold ? "text-base font-bold" : ""}`}
    >
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

function VariantPicker({
  menu,
  kemasan,
  harga,
  onPick,
  onCancel,
}: {
  menu: PosMenu;
  kemasan: PosMenu[];
  harga: (m: PosMenu) => number;
  onPick: (m: PosMenu, v: Varian[]) => void;
  onCancel: () => void;
}) {
  const [pilih, setPilih] = useState<PosMenu>(kemasan[0] ?? menu);
  const [sel, setSel] = useState<Varian[]>([]);
  const groups = [...new Set(pilih.varian.map((v) => v.grup))];
  const toggle = (v: Varian) =>
    setSel((s) =>
      s.some((x) => x.id === v.id)
        ? s.filter((x) => x.id !== v.id)
        : [...s.filter((x) => MULTI.has(v.grup) || x.grup !== v.grup), v],
    );
  // ganti kemasan: pilihan gula/extra yang sama dibawa ke kemasan baru
  const gantiKemasan = (k: PosMenu) => {
    setSel((s) => s.flatMap(x => {const v=k.varian.find(v=>v.grup===x.grup&&v.nama===x.nama);return v?[v]:[];}));
    setPilih(k);
  };
  const total = harga(pilih) + sel.reduce((n, v) => n + v.tambahan_harga, 0);
  const btn = (on: boolean) => `rounded-xl border px-3 py-2 text-sm font-medium ${on ? "border-matur-500 bg-matur-500 text-white" : "border-stone-200 bg-white text-kopi-800"}`;
  return (
    <Modal title={menu.nama}>
      <div className="max-h-[60vh] space-y-4 overflow-y-auto">
        {kemasan.length > 0 && (
          <div>
            <p className="mb-1.5 text-sm font-semibold">
              Kemasan <span className="text-xs font-normal text-red-600">wajib</span>
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {kemasan.map((k) => (
                <button key={k.id} type="button" onClick={() => gantiKemasan(k)} className={btn(pilih.id === k.id) + " text-left"}>
                  <span className="block font-semibold">{k.kemasan}</span>
                  <span className={`text-xs ${pilih.id === k.id ? "text-white/90" : "text-matur-700"}`}>{formatRupiah(harga(k))}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {groups.map((g) => (
          <div key={g}>
            <p className="mb-1.5 text-sm font-semibold">
              {g} <span className="text-xs font-normal text-stone-400">{MULTI.has(g) ? "boleh lebih dari satu" : "pilih satu"}</span>
            </p>
            <div className="flex flex-wrap gap-2">
              {pilih.varian
                .filter((v) => v.grup === g)
                .map((v) => extraBerulang(v) ? <div key={v.id} className="flex items-center gap-2 rounded-xl border border-matur-300 bg-matur-50 p-2"><span className="text-sm font-semibold">{v.nama} {v.tambahan_harga ? `+${formatRupiah(v.tambahan_harga)}/shot` : ""}</span><button type="button" aria-label={`Kurangi ${v.nama}`} disabled={!sel.some(x=>x.id===v.id)} onClick={()=>setSel(s=>{const i=s.findIndex(x=>x.id===v.id);return i<0?s:s.filter((_,j)=>j!==i);})} className="size-9 rounded-lg border bg-white disabled:opacity-40">−</button><output aria-label={`Jumlah ${v.nama}`} className="min-w-5 text-center font-bold">{sel.filter(x=>x.id===v.id).length}</output><button type="button" aria-label={`Tambah ${v.nama}`} disabled={sel.filter(x=>x.id===v.id).length>=10} onClick={()=>setSel(s=>[...s,v])} className="size-9 rounded-lg bg-matur-500 font-bold text-white disabled:opacity-40">+</button></div> : (
                  <button key={v.id} type="button" onClick={() => toggle(v)} className={btn(sel.some((x) => x.id === v.id))}>
                    {v.nama}
                    {v.tambahan_harga ? ` +${formatRupiah(v.tambahan_harga)}` : ""}
                  </button>
                ))}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-5 flex items-center justify-end gap-2">
        <span className="mr-auto text-sm text-stone-500">
          Total <b className="text-kopi-900">{formatRupiah(total)}</b>
        </span>
        <button onClick={onCancel} className="rounded-lg border px-4 py-2 text-sm">
          Batal
        </button>
        <button onClick={() => onPick(pilih, sel)} className="rounded-lg bg-matur-500 px-4 py-2 text-sm font-semibold text-white">
          Tambah
        </button>
      </div>
    </Modal>
  );
}

/** pecahan uang yang biasa diterima: uang pas + pembulatan ke atas */
function saranUang(total: number) {
  const out = new Set<number>([total]);
  for (const k of [5000, 10000, 20000, 50000, 100000]) {
    const n = Math.ceil(total / k) * k;
    if (n > total) out.add(n);
  }
  return [...out].sort((a, b) => a - b).slice(0, 5);
}

/** Pop-up pembayaran tunai: keypad besar, tombol uang cepat, kembalian langsung terlihat. */
export function BayarTunai({
  total,
  diterima,
  setDiterima,
  pending,
  onBatal,
  onSelesai,
}: {
  total: number;
  diterima: string;
  setDiterima: (v: string) => void;
  pending: boolean;
  onBatal: () => void;
  onSelesai: () => void;
}) {
  const uang = num(diterima) || 0;
  const kurang = diterima !== "" && uang < total;
  const kembali = Math.max(0, (diterima === "" ? total : uang) - total);
  const tekan = (k: string) =>
    setDiterima(
      k === "⌫"
        ? diterima.slice(0, -1)
        : (diterima + k).replace(/^0+/, "").slice(0, 10),
    );
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4">
      <div
        role="dialog"
        aria-label="Pembayaran tunai"
        className="w-full max-w-md space-y-3 rounded-t-3xl bg-white p-5 shadow-xl sm:rounded-3xl"
        onKeyDown={(e) => {
          if (/^[0-9]$/.test(e.key)) tekan(e.key);
          else if (e.key === "Backspace") tekan("⌫");
          else if (e.key === "Enter" && !kurang && !pending) onSelesai();
          else if (e.key === "Escape") onBatal();
        }}
        tabIndex={-1}
        ref={(el) => el?.focus()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">💵 Bayar Tunai</h2>
          <button
            onClick={onBatal}
            aria-label="Tutup"
            className="rounded-lg px-2 text-xl text-stone-500"
          >
            ✕
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2 text-center">
          <div className="rounded-2xl bg-stone-50 p-3">
            <p className="text-xs text-stone-500">Total</p>
            <p className="text-xl font-bold tabular-nums">
              {formatRupiah(total)}
            </p>
          </div>
          <div
            className={`rounded-2xl p-3 ${kurang ? "bg-red-50" : "bg-green-50"}`}
          >
            <p className="text-xs text-stone-500">
              {kurang ? "Kurang" : "Kembalian"}
            </p>
            <p
              className={`text-xl font-bold tabular-nums ${kurang ? "text-red-700" : "text-green-700"}`}
            >
              {formatRupiah(kurang ? total - uang : kembali)}
            </p>
          </div>
        </div>
        <div className="rounded-2xl border-2 border-matur-300 px-4 py-2 text-right">
          <p className="text-left text-xs text-stone-500">Uang diterima</p>
          <p className="text-3xl font-bold tabular-nums">
            {diterima === "" ? (
              <span className="text-stone-300">{formatRupiah(total)}</span>
            ) : (
              formatRupiah(uang)
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {saranUang(total).map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setDiterima(String(n))}
              className={`flex-1 rounded-xl border px-2 py-2 text-sm font-semibold ${uang === n ? "border-matur-500 bg-matur-500 text-white" : "border-matur-200 bg-matur-50"}`}
            >
              {n === total ? "Uang pas" : formatRupiah(n)}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "000", "0", "⌫"].map(
            (k) => (
              <button
                key={k}
                type="button"
                onClick={() => tekan(k)}
                className="rounded-xl bg-stone-100 py-3 text-xl font-bold active:bg-stone-200"
              >
                {k}
              </button>
            ),
          )}
        </div>
        <button
          disabled={pending || kurang}
          onClick={onSelesai}
          className="w-full rounded-xl bg-matur-500 py-3 text-lg font-bold text-white disabled:opacity-50"
        >
          {kurang
            ? "Uang kurang"
            : `Selesaikan · kembali ${formatRupiah(kembali)}`}
        </button>
      </div>
    </div>
  );
}
