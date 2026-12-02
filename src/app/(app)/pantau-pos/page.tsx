import { sidikDashboard } from "@/lib/dashboard-sidik";
import { notFound } from "next/navigation";
import { Kosong } from "@/components/ui-halaman";
import { getSession } from "@/lib/session";
import { supabaseServer } from "@/lib/supabase/server";
import type { OmzetHariIni } from "@/components/kartu-omzet";
import {
  PantauView,
  selisihHari,
  tambah,
  tglRe,
  type Detail,
  type Ringkas,
} from "./view";

// Pemantau POS: satu halaman omzet harian, tren, menu terlaris, jam ramai/sepi. Data hanya lewat RPC pantau_pos*.

export default async function PantauPos({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const s = await getSession();
  if (!["pemantau_pos", "owner", "marketing"].includes(s?.active?.role ?? ""))
    notFound();
  const sidik = await sidikDashboard();
  const sp = await searchParams;
  const supabase = await supabaseServer();

  const diminta = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(
    sp.outlet ?? "",
  )
    ? sp.outlet!.toLowerCase()
    : null;
  const { data: awal, error } = await supabase.rpc("pantau_pos_periode", {
    p_outlet: diminta,
  });
  if (error || !awal) {
    return (
      <Kosong ikon="🔒" judul="Data POS tidak bisa dimuat">
        {error?.message ?? "Coba muat ulang halaman."}
      </Kosong>
    );
  }
  const outlets = (awal as Ringkas).outlet;
  const outletId =
    outlets.length === 1
      ? outlets[0].id
      : outlets.some((o) => o.id === diminta)
        ? diminta!
        : null;
  const ringkas = awal as Ringkas;
  const hariIni = ringkas.hari_ini;

  // rentang detail: pilihan cepat atau kustom (maks. 400 hari)
  const rentang = sp.rentang ?? (tglRe.test(sp.dari ?? "") ? "kustom" : "30");
  let dari: string;
  let sampai = hariIni;
  if (
    rentang === "kustom" &&
    tglRe.test(sp.dari ?? "") &&
    tglRe.test(sp.sampai ?? "")
  ) {
    [dari, sampai] = [sp.dari!, sp.sampai!].sort();
    if (sampai > hariIni) sampai = hariIni;
    if (dari > sampai) dari = sampai;
    if (selisihHari(dari, sampai) > 400) dari = tambah(sampai, -400);
  } else if (rentang === "7") dari = tambah(hariIni, -6);
  else if (rentang === "90") dari = tambah(hariIni, -89);
  else if (rentang === "bulan") dari = hariIni.slice(0, 8) + "01";
  else dari = tambah(hariIni, -29);

  const kosong: Detail = {
    kpi: { omzet: 0, trx: 0, diskon: 0, void: 0 },
    harian: [],
    kanal: [],
    jam: [],
    menu: [],
    outlet: [],
  };
  const kemarin = tambah(hariIni, -1);
  const permintaan = new Map<
    string,
    Promise<Awaited<ReturnType<typeof supabase.rpc>>>
  >();
  const detail = (awal: string, akhir: string) => {
    const key = `${awal}/${akhir}`;
    if (!permintaan.has(key)) {
      permintaan.set(
        key,
        Promise.resolve(
          supabase.rpc("pantau_pos", {
            p_outlet: outletId,
            p_dari: awal,
            p_sampai: akhir,
          }),
        ),
      );
    }
    return permintaan.get(key)!;
  };
  const [{ data: det }, { data: hIni }, { data: hKemarin }] = await Promise.all(
    [detail(dari, sampai), detail(hariIni, hariIni), detail(kemarin, kemarin)],
  );
  const d = (det as Detail | null) ?? kosong;
  return (
    <PantauView
      sidik={sidik}
      ringkas={ringkas}
      d={d}
      kartu={kartuHariIni(
        hariIni,
        (hIni as Detail | null) ?? kosong,
        (hKemarin as Detail | null) ?? kosong,
      )}
      outlets={outlets}
      outletId={outletId}
      rentang={rentang}
      dari={dari}
      sampai={sampai}
      hariIni={hariIni}
    />
  );
}

/** Kartu omzet hari ini dari RPC pantau_pos (Pemantau tidak membaca tabel transaksi langsung).
 *  Pembanding "kemarin di jam yang sama": jam-jam penuh sebelum jam sekarang + porsi menit jam berjalan. */
function kartuHariIni(hari: string, ini: Detail, kmrn: Detail): OmzetHariIni {
  const sekarang = new Date();
  const [j, m] = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  })
    .format(sekarang)
    .split(":")
    .map(Number);
  const jamKmrn = kmrn.jam.filter((x) => x.jam <= j);
  const porsi = (x: { jam: number }) => (x.jam < j ? 1 : m / 60);
  return {
    hari,
    sekarang: sekarang.toISOString(),
    omzet: Number(ini.kpi.omzet),
    trx: Number(ini.kpi.trx),
    terakhir: null,
    kemarin_omzet: Math.round(
      jamKmrn.reduce((t, x) => t + Number(x.omzet) * porsi(x), 0),
    ),
    kemarin_trx: Math.round(
      jamKmrn.reduce((t, x) => t + Number(x.trx) * porsi(x), 0),
    ),
    outlet: ini.outlet.map((o) => ({ ...o, omzet: Number(o.omzet) })),
    jam: ini.jam.map((x) => ({ jam: x.jam, trx: Number(x.trx) })),
  };
}
