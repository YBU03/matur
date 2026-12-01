import {
  periodeKomparasi,
  akhirBulan,
  komparasiSebelumnya,
  type RentangKomparasi,
} from "@/lib/komparasi-periode";
import { LAPORAN_COLS, type Laporan } from "@/lib/laporan";
import { rencanaSumber, angkaResmi } from "@/lib/komparasi-sumber";
import { KomparasiResmi, type AngkaKomparasi } from "./komparasi-resmi";
import { supabaseServer } from "@/lib/supabase/server";
import { type Ringkasan } from "../dashboard/sales";
import { rentangTanggal } from "@/lib/promo-tampilan";
import { KomparasiFilter } from "./komparasi-filter";
import { KomparasiView } from "./komparasi-view";

type Outlet = { id: string; nama: string };

/** Tab Komparasi: antar outlet (periode sama) atau antar periode (outlet sama). Hanya membaca POS dan laporan resmi; tidak mengubah transaksi. */
export async function Komparasi({
  outlets,
  sp,
  mode,
}: {
  outlets: Outlet[];
  sp: Record<string, string | undefined>;
  mode: "asli" | "simulasi";
}) {
  const jenis: "outlet" | "periode" =
    sp.km === "periode" ? "periode" : "outlet";
  const ada = (id?: string) => outlets.some((o) => o.id === id);
  const nama = (id: string) =>
    outlets.find((o) => o.id === id)?.nama ?? "Outlet";
  if (outlets.length === 0)
    return (
      <p className="rounded-xl border border-matur-200 bg-matur-50 p-4 text-sm">
        Belum ada outlet aktif yang ditampilkan di Dashboard POS.
      </p>
    );

  const a = ada(sp.a) ? sp.a! : outlets[0].id;
  const b =
    jenis === "outlet"
      ? ada(sp.b) && sp.b !== a
        ? sp.b!
        : (outlets.find((o) => o.id !== a)?.id ?? a)
      : a;
  const pA = sp.p ?? "bulan";
  const pB = sp.pb ?? "sebelumnya";
  const filter = (
    <KomparasiFilter
      key={JSON.stringify(sp)}
      outlets={outlets}
      jenis={jenis}
      a={a}
      b={b}
      p={pA}
      pd={sp.pd}
      ps={sp.ps}
      pb={pB}
      pbd={sp.pbd}
      pbs={sp.pbs}
    />
  );
  let rA: RentangKomparasi, rB: RentangKomparasi;
  try {
    rA = periodeKomparasi(pA, sp.pd, sp.ps);
    rB =
      jenis === "outlet"
        ? rA
        : pB === "sebelumnya"
          ? komparasiSebelumnya(pA, rA)
          : periodeKomparasi(pB, sp.pbd, sp.pbs);
  } catch (e) {
    return (
      <div className="space-y-4">
        {filter}
        <p role="alert" className="rounded-xl bg-amber-50 p-4 text-amber-900">
          {(e as Error).message}
        </p>
      </div>
    );
  }

  if (a === b && jenis === "outlet")
    return (
      <div className="space-y-4">
        {filter}
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          Hanya ada satu outlet aktif. Gunakan mode <b>Antar periode</b> untuk
          membandingkan outlet yang sama di dua periode.
        </p>
      </div>
    );

  const db = await supabaseServer();
  const ambil = async (outlet: string, dari: string, sampai: string) => {
    const { data, error } = await db.rpc("ringkasan_penjualan", {
      p_outlet: outlet,
      p_dari: dari,
      p_sampai: sampai,
      p_mode: mode,
    });
    return { data: (data as Ringkasan | null) ?? null, error: !!error };
  };
  const { data: rapports, error: rapportError } =
    mode === "asli"
      ? await db
          .from("laporan_bulanan")
          .select(LAPORAN_COLS)
          .in("outlet_id", [...new Set([a, b])])
          .eq("mode", "asli")
          .is("deleted_at", null)
          .eq("mitra_disetujui", true)
          .gte(
            "periode",
            [rA.prevDari, rB.prevDari].sort()[0].slice(0, 7) + "-01",
          )
          .lte("periode", [rA.sampai, rB.sampai].sort()[1])
      : { data: [], error: null };
  if (rapportError)
    return (
      <div className="space-y-4">
        {filter}
        <p role="alert">
          Laporan resmi belum dapat dimuat. Coba lagi; data POS tidak digunakan
          sebagai pengganti secara diam-diam.
        </p>
      </div>
    );
  const reports = (rapports ?? []) as unknown as Laporan[];
  let planA, planB;
  try {
    planA = rencanaSumber(
      rA,
      reports.filter((l) => l.outlet_id === a),
    );
    planB = rencanaSumber(
      rB,
      reports.filter((l) => l.outlet_id === b),
    );
  } catch (e) {
    return (
      <div className="space-y-4">
        {filter}
        <p role="alert" className="rounded-xl bg-amber-50 p-4">
          {(e as Error).message}
        </p>
      </div>
    );
  }
  if ([...planA, ...planB].some((x) => x.laporan)) {
    const aggregate = async (
      id: string,
      plan: typeof planA,
    ): Promise<AngkaKomparasi> => {
      const parts = await Promise.all(
        plan.map(async (x) => {
          if (x.laporan)
            return {
              ...angkaResmi(x.laporan),
              sumber: {
                label: `Laporan resmi · ${x.dari.slice(0, 7)}`,
                id: x.laporan.id,
              },
            };
          const pos = await ambil(id, x.dari, x.sampai);
          if (pos.error || !pos.data)
            throw new Error("Data POS belum dapat dimuat. Silakan coba lagi.");
          return {
            omzet: Number(pos.data.kpi.omzet),
            hpp: Number(pos.data.kpi.hpp),
            diskon: Number(pos.data.kpi.diskon),
            laba: null,
            sumber: { label: `POS · ${x.dari} s.d. ${x.sampai}` },
          };
        }),
      );
      return {
        omzet: parts.reduce((t, x) => t + x.omzet, 0),
        hpp: parts.reduce((t, x) => t + x.hpp, 0),
        diskon: parts.reduce((t, x) => t + x.diskon, 0),
        laba: parts.every((x) => x.laba !== null)
          ? parts.reduce((t, x) => t + (x.laba ?? 0), 0)
          : null,
        sumber: parts.map((x) => x.sumber),
      };
    };
    try {
      const [aa, bb] = await Promise.all([
        aggregate(a, planA),
        aggregate(b, planB),
      ]);
      return (
        <div className="space-y-4">
          {filter}
          <KomparasiResmi
            a={aa}
            b={bb}
            judulA={`${nama(a)} · ${rentangTanggal(rA.dari, rA.sampai)}`}
            judulB={`${nama(b)} · ${rentangTanggal(rB.dari, rB.sampai)}`}
            hariA={rA.hari}
            hariB={rB.hari}
          />
        </div>
      );
    } catch (e) {
      return (
        <div className="space-y-4">
          {filter}
          <p role="alert">{(e as Error).message}</p>
        </div>
      );
    }
  }
  const previous = async (outlet: string, r: RentangKomparasi) => {
    // Hindari badge pertumbuhan dari POS lama yang tidak mencakup laporan resmi.
    const officiel = reports.some(
      (l) =>
        l.outlet_id === outlet &&
        l.periode <= r.prevSampai &&
        akhirBulan(l.periode.slice(0, 7)) >= r.prevDari,
    );
    return officiel
      ? { data: null, error: false }
      : ambil(outlet, r.prevDari, r.prevSampai);
  };
  const [dA, dB, prevA, prevB] = await Promise.all([
    ambil(a, rA.dari, rA.sampai),
    ambil(b, rB.dari, rB.sampai),
    previous(a, rA),
    previous(b, rB),
  ]);
  const label = (r: { dari: string; sampai: string }) =>
    rentangTanggal(r.dari, r.sampai);
  const sisiA =
    jenis === "outlet"
      ? { judul: nama(a), sub: label(rA) }
      : { judul: label(rA), sub: nama(a) };
  const sisiB =
    jenis === "outlet"
      ? { judul: nama(b), sub: label(rB) }
      : { judul: label(rB), sub: nama(a) };

  return (
    <div className="space-y-4">
      {filter}
      <p className="text-xs text-stone-500">
        Sumber: transaksi POS · A {rA.hari} hari; B {rB.hari} hari. Bulan
        berjalan sampai hari ini. Tidak ada laporan resmi pada rentang ini.
      </p>
      {a === b && jenis === "outlet" ? (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          Hanya ada satu outlet aktif. Gunakan mode <b>Antar periode</b> untuk
          membandingkan outlet yang sama di dua periode.
        </p>
      ) : (
        <KomparasiView
          jenis={jenis}
          sisiA={sisiA}
          sisiB={sisiB}
          dA={dA.data}
          dB={dB.data}
          prevA={prevA.data}
          prevB={prevB.data}
          rA={{ dari: rA.dari, sampai: rA.sampai, hari: rA.hari }}
          rB={{ dari: rB.dari, sampai: rB.sampai, hari: rB.hari }}
          error={dA.error || dB.error}
          simulasi={mode === "simulasi"}
        />
      )}
    </div>
  );
}
