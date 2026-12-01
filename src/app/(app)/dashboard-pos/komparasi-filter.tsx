"use client";

// Pemilih Komparasi: mode (antar outlet / antar periode), outlet A & B, periode A & B. Disimpan di URL.
import { useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { hariJakarta, periodeKomparasi } from "@/lib/komparasi-periode";

const PERIODE: [string, string][] = [
  ["hari", "Hari ini"],
  ["kemarin", "Kemarin"],
  ["7", "7 hari terakhir"],
  ["30", "30 hari terakhir"],
  ["bulan", "Bulan ini"],
  ["bulan_lalu", "Bulan lalu"],
  ["90", "90 hari terakhir"],
  ["pilih_bulan", "Pilih bulan & tahun…"],
  ["kustom", "Pilih tanggal…"],
];
const kotak =
  "w-full rounded-xl border border-matur-200 bg-white px-3 py-2 text-sm font-semibold text-kopi-900 outline-none focus:border-matur-500 focus:ring-2 focus:ring-matur-100";
const WARNA = { a: "#eb6834", b: "#2a78d6" };

const Label = ({
  warna,
  children,
}: {
  warna?: string;
  children: React.ReactNode;
}) => (
  <span className="mb-1 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-stone-500">
    {warna && (
      <span className="size-2.5 rounded-full" style={{ background: warna }} />
    )}
    {children}
  </span>
);

export function KomparasiFilter({
  outlets,
  jenis,
  a,
  b,
  p,
  pd,
  ps,
  pb,
  pbd,
  pbs,
}: {
  outlets: { id: string; nama: string }[];
  jenis: "outlet" | "periode";
  a: string;
  b: string;
  p: string;
  pd?: string;
  ps?: string;
  pb: string;
  pbd?: string;
  pbs?: string;
}) {
  const router = useRouter();
  const sp = useSearchParams();
  const [pending, start] = useTransition();
  const [draft, setDraft] = useState<Record<string, string | undefined>>({
    km: jenis,
    a,
    b,
    p,
    pd,
    ps,
    pb,
    pbd,
    pbs,
  });
  const [error, setError] = useState("");
  const set = (ubah: Record<string, string | undefined>) => {
    setDraft((d) => ({ ...d, ...ubah }));
    setError("");
  };
  const submit = () => {
    try {
      periodeKomparasi(draft.p ?? "bulan", draft.pd, draft.ps);
      if (draft.km === "periode" && draft.pb !== "sebelumnya")
        periodeKomparasi(draft.pb ?? "bulan", draft.pbd, draft.pbs);
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    const q = new URLSearchParams(sp.toString());
    const ubah = draft;
    q.set("tab", "komparasi");
    for (const [k, v] of Object.entries(ubah)) v ? q.set(k, v) : q.delete(k);
    start(() =>
      router.push(`/dashboard-pos?${q.toString()}`, { scroll: false }),
    );
  };
  const renderPeriode = ({
    nilai,
    kunci,
    dari,
    sampai,
    kD,
    kS,
    sebelumnya,
  }: {
    nilai: string;
    kunci: string;
    dari?: string;
    sampai?: string;
    kD: string;
    kS: string;
    sebelumnya?: boolean;
  }) => (
    <div className="space-y-2">
      <select
        aria-label={`${kunci === "p" ? "A" : "B"}: jenis periode`}
        className={kotak}
        value={nilai}
        onChange={(e) =>
          set({ [kunci]: e.target.value, [kD]: undefined, [kS]: undefined })
        }
      >
        {sebelumnya && (
          <option value="sebelumnya">
            {["pilih_bulan", "bulan", "bulan_lalu"].includes(draft.p ?? "")
              ? "Bulan sebelumnya (kalender)"
              : "Periode sebelumnya (panjang sama)"}
          </option>
        )}
        {PERIODE.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      {nilai === "pilih_bulan" && (
        <input
          type="month"
          aria-label={`${kunci === "p" ? "A" : "B"}: bulan dan tahun`}
          max={hariJakarta().slice(0, 7)}
          className={kotak}
          value={dari?.slice(0, 7) ?? ""}
          onChange={(e) => set({ [kD]: e.target.value })}
        />
      )}
      {nilai === "kustom" && (
        <div className="grid grid-cols-2 gap-2">
          <input
            type="date"
            aria-label={`${kunci === "p" ? "A" : "B"}: tanggal awal`}
            className={kotak}
            value={dari ?? ""}
            onChange={(e) => set({ [kD]: e.target.value })}
          />
          <input
            type="date"
            aria-label={`${kunci === "p" ? "A" : "B"}: tanggal akhir`}
            className={kotak}
            value={sampai ?? ""}
            onChange={(e) => set({ [kS]: e.target.value })}
          />
        </div>
      )}
    </div>
  );

  jenis = draft.km === "periode" ? "periode" : "outlet";
  a = draft.a ?? a;
  b = draft.b ?? b;
  p = draft.p ?? p;
  pb = draft.pb ?? pb;
  pd = draft.pd;
  ps = draft.ps;
  pbd = draft.pbd;
  pbs = draft.pbs;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className={`rounded-2xl border border-matur-100 bg-white p-4 shadow-sm transition ${pending ? "opacity-70" : ""}`}
      aria-busy={pending}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="flex rounded-2xl bg-matur-50 p-1 text-sm font-semibold"
          role="tablist"
          aria-label="Jenis komparasi"
        >
          {(
            [
              ["outlet", "🏪 Antar outlet"],
              ["periode", "🗓️ Antar periode"],
            ] as const
          ).map(([v, l]) => (
            <button
              type="button"
              key={v}
              role="tab"
              aria-selected={jenis === v}
              onClick={() => set({ km: v })}
              className={`rounded-xl px-3 py-1.5 ${jenis === v ? "bg-white text-kopi-900 shadow-sm" : "text-stone-500 hover:text-kopi-900"}`}
            >
              {l}
            </button>
          ))}
        </div>
        {pending && (
          <span className="text-xs font-semibold text-matur-700">
            ⏳ Memuat perbandingan…
          </span>
        )}
      </div>
      {jenis === "outlet" ? (
        <div className="mt-4 grid items-end gap-3 md:grid-cols-[1fr_auto_1fr_1fr]">
          <label className="block">
            <Label warna={WARNA.a}>Outlet A</Label>
            <select
              className={kotak}
              value={a}
              onChange={(e) =>
                set({
                  a: e.target.value,
                  ...(e.target.value === b ? { b: a } : {}),
                })
              }
            >
              {outlets.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.nama}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            title="Tukar outlet"
            onClick={() => set({ a: b, b: a })}
            className="mx-auto grid size-10 place-items-center rounded-full bg-gradient-to-br from-matur-400 to-orange-600 text-sm font-black text-white shadow-md hover:scale-105"
          >
            ⇄
          </button>
          <label className="block">
            <Label warna={WARNA.b}>Outlet B</Label>
            <select
              className={kotak}
              value={b}
              onChange={(e) =>
                set({
                  b: e.target.value,
                  ...(e.target.value === a ? { a: b } : {}),
                })
              }
            >
              {outlets.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.nama}
                </option>
              ))}
            </select>
          </label>
          <div>
            <Label>Periode (sama untuk keduanya)</Label>
            {renderPeriode({
              nilai: p,
              kunci: "p",
              dari: pd,
              sampai: ps,
              kD: "pd",
              kS: "ps",
            })}
          </div>
        </div>
      ) : (
        <div className="mt-4 grid items-start gap-3 md:grid-cols-3">
          <label className="block">
            <Label>Outlet</Label>
            <select
              className={kotak}
              value={a}
              onChange={(e) => set({ a: e.target.value })}
            >
              {outlets.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.nama}
                </option>
              ))}
            </select>
          </label>
          <div>
            <Label warna={WARNA.a}>Periode A</Label>
            {renderPeriode({
              nilai: p,
              kunci: "p",
              dari: pd,
              sampai: ps,
              kD: "pd",
              kS: "ps",
            })}
          </div>
          <div>
            <Label warna={WARNA.b}>Periode B</Label>
            {renderPeriode({
              nilai: pb,
              kunci: "pb",
              dari: pbd,
              sampai: pbs,
              kD: "pbd",
              kS: "pbs",
              sebelumnya: true,
            })}
          </div>
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-matur-100 pt-4">
        <button
          type="submit"
          disabled={pending}
          className="rounded-xl bg-matur-500 px-5 py-2 font-bold text-white disabled:opacity-50"
        >
          {pending ? "Memuat…" : "Tampilkan perbandingan"}
        </button>
        <p className="text-xs text-stone-500">
          Atur kedua periode, lalu tampilkan. Bulan berjalan dihitung sampai
          hari ini.
        </p>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </form>
  );
}
