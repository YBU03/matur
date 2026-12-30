"use client";
import { tanya } from "@/components/dialog-tanya";

import { hariLibur, rekapLibur } from "@/lib/jadwal/hari-libur";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartCard } from "@/components/charts";
import { ChipHeader, HeaderHalaman } from "@/components/ui-halaman";
import { CalendarOff, Pencil, Plus, UserMinus, UserPlus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import {
  defaultScope,
  resolveGenerateRange,
  type GenerateScope,
} from "@/lib/jadwal/range";
import {
  eachDate,
  hariIni,
  monthLabel,
  monthRange,
  monthWeeks,
  shiftMonth,
  weekdayIndex,
  WEEKDAY_LABELS,
} from "@/lib/jadwal/waktu";
import type { AturanSdm, Izin, Jadwal, Shift, Staf } from "@/lib/sdm";
import { Modal as BaseModal } from "@/components/confirm-edit";
import {
  kelolaJadwalHarian,
  aturJatahLibur,
  aturSdm,
  batalIzinAtasan,
  catatIzinStaf,
  generateJadwal,
  hapusDraft,
  isiShiftStandar,
  aturPosisiJadwal,
  aturPosisiOutlet,
  simpanShift,
  putusIzin,
  tambahJadwal,
  terbitkanJadwal,
  type Result,
} from "@/lib/sdm-actions";

function Modal(p: React.ComponentProps<typeof BaseModal>) {
  return <BaseModal {...p} scrollable />;
}
function Pesan({ r }: { r?: Result | null }) {
  return r ? (
    <p
      role={r.error ? "alert" : "status"}
      className={`rounded-xl p-3 text-sm ${r.error ? "bg-red-50 text-red-800" : "bg-green-50 text-green-800"}`}
    >
      {r.error ?? r.ok}
    </p>
  ) : null;
}

type Props = {
  outlets: { id: string; nama: string }[];
  outlet: { id: string; nama: string; jam: string | null; posisi: { nama: string; min: number }[] };
  bulan: string;
  tab: string;
  shifts: Shift[];
  staf: Staf[];
  jadwal: Jadwal[];
  izin: Izin[];
  aturan: AturanSdm;
  bisaAturan: boolean;
};

const JENIS_IZIN: Record<string, string> = {
  izin: "Izin",
  libur: "Libur",
  sakit: "Sakit",
};
const namaDepan = (n: string) => n.split(" ")[0];

export function JadwalView(p: Props) {
  const router = useRouter();
  const [tab, setTab] = useState(p.tab);
  useEffect(() => setTab(p.tab), [p.tab]);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<
    | (Result & {
        kurang?: {
          tanggal: string;
          shift: string;
          ada: number;
          butuh: number;
        }[];
      })
    | null
  >(null);
  const href = (q: Record<string, string>) =>
    `/jadwal?${new URLSearchParams({ outlet: p.outlet.id, bulan: p.bulan, ...(tab !== "kalender" ? { tab } : {}), ...q })}`;
  const jalankan: Aksi["jalankan"] = (f, after) =>
    start(async () => {
      setMsg(null);
      try {
        const r = await f();
        setMsg(r);
        if (!r.error) {
          after?.();
          router.refresh();
        }
      } catch {
        setMsg({
          error:
            "Koneksi bermasalah. Input tetap ada; periksa riwayat sebelum mencoba kembali.",
        });
      }
    });

  const tabs = [
    { id: "kalender", label: "Kalender" },
    { id: "shift", label: `Shift (${p.shifts.filter((s) => s.aktif).length})` },
    { id: "staf", label: `Staf (${p.staf.length})` },
    ...(p.bisaAturan ? [{ id: "aturan", label: "Aturan" }] : []),
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <HeaderHalaman
        judul="Jadwal Shift"
        ikon="📅"
        keterangan="Susun draft otomatis, periksa & ubah, lalu terbitkan agar terlihat oleh kasir & barista."
      >
        <ChipHeader>🏪 {p.outlet.nama}</ChipHeader>
        <ChipHeader>👥 {p.staf.length} staf</ChipHeader>
        <ChipHeader>🗓️ {p.jadwal.length} jadwal bulan ini</ChipHeader>
      </HeaderHalaman>
      <div className="flex flex-wrap items-center gap-2">
        {p.outlets.length > 1 && (
          <select
            value={p.outlet.id}
            onChange={(e) =>
              router.push(`/jadwal?outlet=${e.target.value}&bulan=${p.bulan}`)
            }
            className="rounded-lg border bg-white px-3 py-2 text-sm"
          >
            {p.outlets.map((o) => (
              <option key={o.id} value={o.id}>
                {o.nama}
              </option>
            ))}
          </select>
        )}
        <div className="flex items-center rounded-lg border bg-white text-sm">
          <Link
            href={href({ bulan: shiftMonth(p.bulan, -1) })}
            className="px-3 py-2 hover:bg-matur-50"
            aria-label="Bulan sebelumnya"
          >
            ‹
          </Link>
          <span className="min-w-32 text-center font-semibold capitalize">
            {monthLabel(p.bulan)}
          </span>
          <Link
            href={href({ bulan: shiftMonth(p.bulan, 1) })}
            className="px-3 py-2 hover:bg-matur-50"
            aria-label="Bulan berikutnya"
          >
            ›
          </Link>
        </div>
      </div>
      <nav
        role="tablist"
        aria-label="Pengaturan jadwal"
        className="flex gap-1 overflow-x-auto border-b border-matur-200"
      >
        {tabs.map((t) => (
          <button
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            aria-controls={`jadwal-panel-${t.id}`}
            key={t.id}
            onClick={() => {
              setMsg(null);
              setTab(t.id);
              router.replace(href({ tab: t.id }), { scroll: false });
            }}
            className={`whitespace-nowrap rounded-t-xl border-b-2 px-4 py-3 text-sm font-semibold ${tab === t.id ? "border-matur-500 bg-amber-50 text-kopi-900" : "border-transparent text-stone-500 hover:bg-stone-50"}`}
          >
            {t.label}
          </button>
        ))}
      </nav>
      {msg && (
        <div
          className={`rounded-xl px-4 py-3 text-sm ${msg.error ? "bg-red-50 text-red-700" : "bg-green-50 text-green-800"}`}
        >
          {msg.error ?? msg.ok}
          {!!msg.kurang?.length && (
            <ul className="mt-1 list-inside list-disc text-amber-800">
              {msg.kurang.slice(0, 8).map((k) => (
                <li key={k.tanggal + k.shift}>
                  {k.tanggal} · {k.shift}: {k.ada}/{k.butuh} orang
                </li>
              ))}
              {msg.kurang.length > 8 && (
                <li>
                  dan {msg.kurang.length - 8} lainnya (tanda merah di kalender)
                </li>
              )}
            </ul>
          )}
        </div>
      )}
      <section role="tabpanel" id={`jadwal-panel-${tab}`}>
        {tab === "shift" ? (
          <ShiftTab {...p} pending={pending} jalankan={jalankan} />
        ) : tab === "staf" ? (
          <StafTab {...p} pending={pending} jalankan={jalankan} />
        ) : tab === "aturan" && p.bisaAturan ? (
          <AturanTab aturan={p.aturan} pending={pending} jalankan={jalankan} />
        ) : (
          <Kalender {...p} pending={pending} jalankan={jalankan} pesan={msg} />
        )}
      </section>
    </div>
  );
}

type Aksi = {
  pending: boolean;
  pesan?: Result | null;
  jalankan: (f: () => Promise<Result>, after?: () => void) => void;
};

function TambahHarian({
  p,
  tanggal,
  close,
  aktif,
  terbit,
}: {
  p: Props & Aksi;
  tanggal: string;
  close: () => void;
  aktif: Shift[];
  terbit: boolean;
}) {
  const [v, setV] = useState({
    tanggal,
    pengguna: p.staf[0]?.id ?? "",
    jenis: "kerja",
    shift: aktif[0]?.id ?? "",
    khusus: false,
    mulai: aktif[0]?.jam_mulai ?? "08:00",
    selesai: aktif[0]?.jam_selesai ?? "16:00",
    alasan: "",
  });
  const cls = "mt-1 block w-full rounded-xl border p-2.5";
  return (
    <Modal
      title="Tambah jadwal / libur / izin"
      onClose={() => !p.pending && close()}
    >
      <form
        className="space-y-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          p.jalankan(
            () =>
              kelolaJadwalHarian({
                aksi: v.jenis === "kerja" ? "tambah" : "tandai",
                outlet_id: p.outlet.id,
                tanggal: v.tanggal,
                pengguna_id: v.pengguna,
                shift_id: v.shift,
                terbit,
                jenis: v.jenis,
                alasan: v.alasan,
                khusus: v.khusus,
                mulai: v.mulai,
                selesai: v.selesai,
              }),
            close,
          );
        }}
      >
        <Pesan r={p.pesan} />
        <fieldset disabled={p.pending} className="space-y-3">
          <label className="block">
            Tanggal
            <input
              required
              type="date"
              className={cls}
              value={v.tanggal}
              onChange={(e) => setV({ ...v, tanggal: e.target.value })}
            />
          </label>
          <label className="block">
            Staf
            <select
              required
              className={cls}
              value={v.pengguna}
              onChange={(e) => setV({ ...v, pengguna: e.target.value })}
            >
              {p.staf.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.nama}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            Status hari
            <select
              className={cls}
              value={v.jenis}
              onChange={(e) => setV({ ...v, jenis: e.target.value })}
            >
              <option value="kerja">Masuk kerja</option>
              <option value="libur">Libur</option>
              <option value="izin">Izin</option>
              <option value="sakit">Sakit</option>
            </select>
          </label>
          {v.jenis === "kerja" && (
            <>
              <label className="block">
                Shift
                <select
                  required
                  value={v.shift}
                  className={cls}
                  onChange={(e) => {
                    const sh = aktif.find((s) => s.id === e.target.value);
                    setV({
                      ...v,
                      shift: e.target.value,
                      mulai: sh?.jam_mulai ?? v.mulai,
                      selesai: sh?.jam_selesai ?? v.selesai,
                    });
                  }}
                >
                  {aktif.map((sh) => (
                    <option value={sh.id} key={sh.id}>
                      {sh.nama} · {sh.jam_mulai}–{sh.jam_selesai}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex gap-2">
                <input
                  type="checkbox"
                  checked={v.khusus}
                  onChange={(e) => setV({ ...v, khusus: e.target.checked })}
                />
                Jam khusus tanggal ini
              </label>
              {v.khusus && (
                <div className="grid grid-cols-2 gap-2">
                  <label>
                    Mulai
                    <input
                      type="time"
                      required
                      value={v.mulai}
                      className={cls}
                      onChange={(e) => setV({ ...v, mulai: e.target.value })}
                    />
                  </label>
                  <label>
                    Selesai
                    <input
                      type="time"
                      required
                      value={v.selesai}
                      className={cls}
                      onChange={(e) => setV({ ...v, selesai: e.target.value })}
                    />
                  </label>
                </div>
              )}
            </>
          )}
          <label className="block">
            Catatan / alasan
            <textarea
              value={v.alasan}
              className={cls}
              onChange={(e) => setV({ ...v, alasan: e.target.value })}
            />
          </label>
          <p className="text-xs text-stone-500">
            {v.jenis === "kerja"
              ? terbit
                ? "Mengikuti periode yang sudah terbit; perubahan terlihat oleh staf."
                : "Disimpan sebagai draft, lalu terbitkan agar terlihat oleh staf."
              : "Status langsung disetujui dan semua shift staf pada tanggal ini dilepas. Jadwal yang sudah memiliki absensi dilindungi."}
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={close}
              className="rounded-xl border px-4 py-2"
            >
              Batal
            </button>
            <button
              disabled={!v.pengguna || (v.jenis === "kerja" && !v.shift)}
              type="submit"
              className="rounded-xl bg-kopi-900 px-4 py-2 font-semibold text-white disabled:opacity-50"
            >
              {p.pending ? "Menyimpan…" : "Simpan"}
            </button>
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}

function Kalender(p: Props & Aksi) {
  const today = hariIni();
  const [scope, setScope] = useState<GenerateScope>(
    defaultScope(p.bulan, today),
  );
  const [minggu, setMinggu] = useState(1);
  const [tanggalPilih, setTanggalPilih] = useState(
    today.startsWith(p.bulan) ? today : monthRange(p.bulan).start,
  );
  const [jour, setJour] = useState<string | null>(null);
  const [ajout, setAjout] = useState<string | null>(null);
  const [pilihStaf, setPilihStaf] = useState<Record<string, string>>({});
  const [formLibur, setFormLibur] = useState<Record<string, { id: string; jenis: string }>>({});
  const [edit, setEdit] = useState<{
    j: Jadwal;
    shiftId: string;
    penggunaId: string;
    tanggal: string;
    khusus: boolean;
    mulai: string;
    selesai: string;
  } | null>(null);
  const [izinAksi, setIzinAksi] = useState<{ i: Izin; alasan: string } | null>(
    null,
  );
  const [liburAksi, setLiburAksi] = useState<LiburAksi | null>(null);
  const aktif = p.shifts.filter((s) => s.aktif && !s.induk_shift_id);
  const editRow = (j: Jadwal) => {
    const sh = p.shifts.find((s) => s.id === j.shift_id);
    setEdit({
      j,
      shiftId: sh?.induk_shift_id ?? j.shift_id,
      penggunaId: j.pengguna_id,
      tanggal: j.tanggal,
      khusus: !!sh?.induk_shift_id,
      mulai: sh?.jam_mulai ?? "08:00",
      selesai: sh?.jam_selesai ?? "16:00",
    });
  };
  const { start, end } = monthRange(p.bulan);
  const dates = eachDate(start, end);
  const nama = new Map(p.staf.map((s) => [s.id, s.nama]));
  const byCell = new Map<string, Jadwal[]>();
  for (const j of p.jadwal) {
    const source = p.shifts.find((s) => s.id === j.shift_id);
    const k = `${j.tanggal}|${source?.induk_shift_id ?? j.shift_id}`;
    byCell.set(k, [...(byCell.get(k) ?? []), j]);
  }
  const izinHari = new Map<string, Izin[]>();
  for (const i of p.izin)
    izinHari.set(i.tanggal, [...(izinHari.get(i.tanggal) ?? []), i]);
  const draft = p.jadwal.filter((j) => j.status === "draft").length;
  // jadwal bulan ini sudah diterbitkan (tanpa draft): tambahan orang langsung ikut terbit
  const sudahTerbit =
    draft === 0 && p.jadwal.some((j) => j.status === "terbit");
  const namaShift = new Map(p.shifts.map((x) => [x.id, x.nama]));
  // hari libur gaya Makaryo: staf tanpa shift pada hari yang sudah dijadwalkan (bukan izin/sakit)
  const libur = hariLibur(
    p.staf.map((x) => x.id),
    p.jadwal,
    p.izin,
  );
  const rekap = rekapLibur(
    p.staf.map((x) => x.id),
    p.jadwal,
    p.izin,
  );
  const range = resolveGenerateRange({
    month: p.bulan,
    scope,
    weekIndex: minggu,
    today,
  });
  const shiftLama = new Set(
    p.jadwal
      .map(
        (j) =>
          p.shifts.find((s) => s.id === j.shift_id)?.induk_shift_id ??
          j.shift_id,
      )
      .filter((id) => !aktif.some((s) => s.id === id)),
  );
  const tampilShift = [
    ...aktif,
    ...p.shifts.filter((s) => !s.induk_shift_id && shiftLama.has(s.id)),
  ];

  const ikonBtn =
    "grid size-8 shrink-0 place-items-center rounded-lg text-stone-500 hover:bg-white hover:text-kopi-900 disabled:opacity-40";
  const pilihCls =
    "min-w-0 flex-1 rounded-xl border border-stone-200 bg-white px-2.5 py-2 text-xs text-kopi-900 outline-none focus:border-matur-400";
  const tambahBtn =
    "grid size-9 shrink-0 place-items-center rounded-xl bg-violet-100 text-violet-700 hover:bg-violet-200 disabled:opacity-40";
  const hapusDariShift = async (j: Jadwal) => {
    if (
      !(await tanya(
        `Lepas ${nama.get(j.pengguna_id) ?? "staf"} dari ${namaShift.get(j.shift_id) ?? "shift"} ${j.tanggal}?`,
      ))
    )
      return;
    p.jalankan(() =>
      kelolaJadwalHarian({
        aksi: "hapus",
        outlet_id: p.outlet.id,
        id: j.id,
        versi: j.versi ?? 0,
      }),
    );
  };
  const kartuHari = (d: string) => {
    const izinD = izinHari.get(d) ?? [];
    const liburD = libur.get(d) ?? [];
    const izinSetuju = (id: string) =>
      izinD.find((i) => i.pengguna_id === id && i.status === "disetujui");
    // izin/sakit (dan libur yang masih menunggu) tampil di kotak yang sama
    const izinLain = izinD.filter(
      (i) =>
        (i.jenis !== "libur" || i.status !== "disetujui") &&
        !liburD.includes(i.pengguna_id),
    );
    const sudahDiKotak = new Set([
      ...liburD,
      ...izinD.filter((i) => i.status === "disetujui").map((i) => i.pengguna_id),
    ]);
    const calonLibur = p.staf.filter((st) => !sudahDiKotak.has(st.id));
    const fl = formLibur[d] ?? { id: "", jenis: "libur" };
    const punyaShift = (id: string) =>
      p.jadwal.some((j) => j.tanggal === d && j.pengguna_id === id);
    return (
      <div
        key={d}
        className={`space-y-2 rounded-2xl border bg-white p-2.5 text-xs ${d === today ? "border-matur-500 ring-2 ring-matur-200" : "border-matur-100"}`}
      >
        <button
          type="button"
          onClick={() => setJour(d)}
          className="flex w-full items-center justify-between rounded-xl bg-stone-50 px-3 py-2 text-left font-bold text-kopi-900 hover:bg-amber-50"
          aria-label={`Kelola jadwal ${d}`}
        >
          <span className="text-sm">
            {WEEKDAY_LABELS[weekdayIndex(d)]} {Number(d.slice(8))}
          </span>
          <span className="text-[11px] font-semibold text-matur-700">
            Kelola ›
          </span>
        </button>
        {tampilShift.map((s, si) => {
          const w = warnaShift(si);
          const isi = byCell.get(`${d}|${s.id}`) ?? [];
          const kurang = s.aktif && isi.length < s.min_orang;
          const k = `${d}|${s.id}`;
          const calon = p.staf.filter(
            (st) =>
              !isi.some((j) => j.pengguna_id === st.id) &&
              !izinD.some(
                (i) =>
                  i.pengguna_id === st.id && i.status === "disetujui",
              ),
          );
          const dipilih = pilihStaf[k] ?? "";
          return (
            <div
              key={s.id}
              className={`rounded-xl border p-2.5 ${kurang ? "border-red-200 bg-red-50/40" : "border-stone-200"}`}
            >
              <div className="mb-2 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-sm font-bold text-kopi-900">
                    <span className={`size-2.5 shrink-0 rounded-full ${w.titik}`} aria-hidden />
                    <span className="truncate">Shift {s.nama}</span>
                  </p>
                  <p className="text-[11px] tabular-nums text-stone-500">
                    {s.jam_mulai.slice(0, 5)} – {s.jam_selesai.slice(0, 5)}
                    {!s.aktif && " · nonaktif"}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${kurang ? "bg-red-100 text-red-700" : "bg-emerald-50 text-emerald-700"}`}
                >
                  {isi.length}/{s.min_orang} orang
                </span>
              </div>
              {!!p.outlet.posisi.length && !!isi.length && (
                <div className="mb-2 flex flex-wrap gap-1">
                  {p.outlet.posisi.map((ps) => {
                    const n = isi.filter((j) => j.posisi === ps.nama).length;
                    const kosong = ps.min > 0 && n < ps.min;
                    return (
                      <span key={ps.nama} className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${kosong ? "bg-amber-100 text-amber-800" : "bg-stone-100 text-stone-600"}`}>
                        {kosong ? "⚠️ " : ""}{ikonPosisi(ps.nama)} {ps.nama} {n}/{ps.min}
                      </span>
                    );
                  })}
                  {isi.some((j) => !j.posisi) && (
                    <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] text-stone-500">{isi.filter((j) => !j.posisi).length} belum diberi posisi</span>
                  )}
                </div>
              )}
              <div className="space-y-1.5">
                {isi.map((j) => {
                  const sh = p.shifts.find((x) => x.id === j.shift_id);
                  return (
                    <div
                      key={j.id}
                      className={`flex items-center gap-2 rounded-xl px-2 py-1.5 ${j.status === "terbit" ? "bg-slate-50" : "border border-dashed border-matur-300 bg-matur-50/60"}`}
                    >
                      <span
                        className={`grid size-7 shrink-0 place-items-center rounded-full text-[10px] font-bold ${w.chip}`}
                        aria-hidden
                      >
                        {inisial(nama.get(j.pengguna_id) ?? "?")}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold text-kopi-900">
                          {nama.get(j.pengguna_id) ?? "?"}
                        </p>
                        <p className="truncate text-[10px] text-stone-500">
                          {j.status === "terbit" ? "Terbit" : "Draft"}
                          {sh?.induk_shift_id &&
                            ` · jam khusus ${sh.jam_mulai.slice(0, 5)}–${sh.jam_selesai.slice(0, 5)}`}
                        </p>
                      </div>
                      {!!p.outlet.posisi.length && (
                        <select
                          value={j.posisi ?? ""}
                          disabled={p.pending}
                          onChange={(e) => p.jalankan(() => aturPosisiJadwal(j.id, e.target.value))}
                          className="max-w-[6.5rem] shrink-0 rounded-lg border border-stone-200 bg-white px-1 py-1 text-[11px]"
                          title="Posisi bertugas"
                          aria-label={`Posisi ${nama.get(j.pengguna_id) ?? ""}`}
                        >
                          <option value="">Posisi…</option>
                          {[...new Set([...p.outlet.posisi.map((x) => x.nama), ...(j.posisi ? [j.posisi] : [])])].map((n) => (
                            <option key={n} value={n}>{ikonPosisi(n)} {n}</option>
                          ))}
                        </select>
                      )}
                      <button
                        type="button"
                        disabled={p.pending}
                        onClick={() => editRow(j)}
                        className={ikonBtn}
                        title="Ubah shift / jam / orang"
                        aria-label={`Ubah jadwal ${nama.get(j.pengguna_id) ?? ""}`}
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        disabled={p.pending}
                        onClick={() => hapusDariShift(j)}
                        className={`${ikonBtn} hover:text-red-600`}
                        title="Lepas dari shift"
                        aria-label={`Lepas ${nama.get(j.pengguna_id) ?? ""} dari shift`}
                      >
                        <UserMinus size={15} />
                      </button>
                    </div>
                  );
                })}
                {s.aktif && !!calon.length && (
                  <div className="flex items-center gap-1.5 pt-0.5">
                    <select
                      value={dipilih}
                      onChange={(e) =>
                        setPilihStaf({ ...pilihStaf, [k]: e.target.value })
                      }
                      className={pilihCls}
                      aria-label={`Pilih staf untuk shift ${s.nama} ${d}`}
                    >
                      <option value="">Pilih staf…</option>
                      {calon.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nama}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={p.pending || !dipilih}
                      onClick={() =>
                        p.jalankan(
                          () =>
                            tambahJadwal(
                              p.outlet.id,
                              s.id,
                              dipilih,
                              d,
                              sudahTerbit,
                            ),
                          () => setPilihStaf({ ...pilihStaf, [k]: "" }),
                        )
                      }
                      className={tambahBtn}
                      title={sudahTerbit ? "Tambah (langsung terbit)" : "Tambah sebagai draft"}
                      aria-label={`Tambah ke shift ${s.nama}`}
                    >
                      <UserPlus size={16} />
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-2.5">
          <p className="mb-1.5 flex items-center gap-1.5 text-sm font-bold text-kopi-900">
            <CalendarOff size={15} className="text-emerald-600" />
            Libur hari ini
          </p>
          {!liburD.length && !izinLain.length && (
            <p className="mb-2 text-[11px] text-stone-500">
              Belum ada yang libur hari ini.
            </p>
          )}
          <div className="space-y-1.5">
            {liburD.map((id) => {
              const iz = izinSetuju(id);
              return (
                <div key={id} className="flex items-center gap-2 rounded-xl bg-white px-2 py-1.5">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-emerald-100 text-[10px] font-bold text-emerald-800" aria-hidden>
                    {inisial(nama.get(id) ?? "?")}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-kopi-900">{nama.get(id) ?? "?"}</p>
                    <p className="truncate text-[10px] text-stone-500">
                      {iz ? "Libur · pengajuan disetujui" : "Libur mingguan · tidak dapat shift"}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={p.pending}
                    onClick={() => setLiburAksi({ d, id, mode: "menu", shiftId: aktif[0]?.id ?? "" })}
                    className={ikonBtn}
                    title="Ganti orang / pindah tanggal libur"
                    aria-label={`Ubah libur ${nama.get(id) ?? ""}`}
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    type="button"
                    disabled={p.pending}
                    onClick={async () => {
                      if (iz) {
                        if ((await tanya(`Batalkan libur ${nama.get(id) ?? ""} pada ${d}?`))) p.jalankan(() => batalIzinAtasan(iz.id));
                      } else setLiburAksi({ d, id, mode: "masuk", shiftId: aktif[0]?.id ?? "" });
                    }}
                    className={`${ikonBtn} hover:text-red-600`}
                    title={iz ? "Batalkan libur" : "Jadikan masuk (pilih shift)"}
                    aria-label={`Batalkan libur ${nama.get(id) ?? ""}`}
                  >
                    <UserMinus size={15} />
                  </button>
                </div>
              );
            })}
            {izinLain.map((i) => (
              <div key={i.id} className={`flex items-center gap-2 rounded-xl px-2 py-1.5 ${i.status === "menunggu" ? "bg-amber-50 ring-1 ring-amber-200" : "bg-white"}`}>
                <span className={`grid size-7 shrink-0 place-items-center rounded-full text-[10px] font-bold ${i.jenis === "sakit" ? "bg-rose-100 text-rose-800" : "bg-sky-100 text-sky-800"}`} aria-hidden>
                  {inisial(nama.get(i.pengguna_id) ?? "?")}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-kopi-900">{nama.get(i.pengguna_id) ?? "?"}</p>
                  <p className="truncate text-[10px] text-stone-500">
                    {JENIS_IZIN[i.jenis]} · {i.status === "menunggu" ? "menunggu persetujuan" : i.status === "disetujui" ? "disetujui" : i.status}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={p.pending}
                  onClick={() => setIzinAksi({ i, alasan: "" })}
                  className={ikonBtn}
                  title={i.status === "menunggu" ? "Setujui / tolak" : "Kelola izin"}
                  aria-label={`Kelola ${JENIS_IZIN[i.jenis]} ${nama.get(i.pengguna_id) ?? ""}`}
                >
                  <Pencil size={15} />
                </button>
                {i.status === "disetujui" && (
                  <button
                    type="button"
                    disabled={p.pending}
                    onClick={async () => (await tanya(`Batalkan ${JENIS_IZIN[i.jenis].toLowerCase()} ${nama.get(i.pengguna_id) ?? ""} pada ${d}?`)) && p.jalankan(() => batalIzinAtasan(i.id))}
                    className={`${ikonBtn} hover:text-red-600`}
                    title="Batalkan"
                    aria-label={`Batalkan ${JENIS_IZIN[i.jenis]} ${nama.get(i.pengguna_id) ?? ""}`}
                  >
                    <UserMinus size={15} />
                  </button>
                )}
              </div>
            ))}
          </div>
          {!!calonLibur.length && (
            <div className="mt-2 space-y-1.5">
              <select
                value={fl.id}
                onChange={(e) => setFormLibur({ ...formLibur, [d]: { ...fl, id: e.target.value } })}
                className={`${pilihCls} w-full`}
                aria-label={`Pilih staf yang libur ${d}`}
              >
                <option value="">Pilih staf…</option>
                {calonLibur.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nama}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-1.5">
                <select
                  value={fl.jenis}
                  onChange={(e) => setFormLibur({ ...formLibur, [d]: { ...fl, jenis: e.target.value } })}
                  className={pilihCls}
                  aria-label="Jenis"
                >
                  <option value="libur">Libur mingguan</option>
                  <option value="izin">Izin</option>
                  <option value="sakit">Sakit</option>
                </select>
                <button
                  type="button"
                  disabled={p.pending || !fl.id}
                  onClick={async () => {
                    const n = nama.get(fl.id) ?? "staf";
                    if (
                      punyaShift(fl.id) &&
                      !(await tanya(`${n} punya shift pada ${d}. Tandai ${JENIS_IZIN[fl.jenis].toLowerCase()}? Shift orang itu di tanggal tsb dilepas.`))
                    )
                      return;
                    p.jalankan(
                      () => catatIzinStaf(p.outlet.id, fl.id, fl.jenis, d, fl.jenis === "libur" ? "" : "Dicatat HRD/SPV"),
                      () => setFormLibur({ ...formLibur, [d]: { id: "", jenis: fl.jenis } }),
                    );
                  }}
                  className="grid size-9 shrink-0 place-items-center rounded-xl bg-emerald-100 text-emerald-700 hover:bg-emerald-200 disabled:opacity-40"
                  title="Tandai libur/izin/sakit"
                  aria-label="Tambah libur"
                >
                  <Plus size={16} />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  if (!p.shifts.length)
    return (
      <p className="rounded-xl border-2 border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
        Outlet ini belum punya shift. Buka tab{" "}
        <Link
          className="font-semibold underline"
          href={`/jadwal?outlet=${p.outlet.id}&bulan=${p.bulan}&tab=shift`}
        >
          Shift
        </Link>{" "}
        untuk mengaturnya.
      </p>
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2 rounded-2xl border border-matur-200 bg-white p-3">
        <label className="text-xs text-stone-500">
          Kelola per tanggal
          <input
            type="date"
            aria-label="Tanggal yang dikelola"
            value={tanggalPilih}
            min={start}
            max={end}
            onChange={(e) => setTanggalPilih(e.target.value)}
            className="mt-1 block rounded-lg border p-2 text-sm text-kopi-900"
          />
        </label>
        <button
          type="button"
          disabled={!tanggalPilih || tanggalPilih < start || tanggalPilih > end}
          onClick={() => setJour(tanggalPilih)}
          className="rounded-xl border border-kopi-900 px-3 py-2 text-sm font-semibold disabled:opacity-40"
        >
          Kelola tanggal
        </button>
        <label className="text-sm">
          <span className="block text-xs text-stone-500">
            Cakupan susun otomatis
          </span>
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value as GenerateScope)}
            className="mt-1 rounded-lg border px-2 py-2"
          >
            <option value="sisa-bulan">Sisa bulan (mulai hari ini)</option>
            <option value="bulan">Satu bulan penuh</option>
            <option value="minggu-ini">Minggu ini</option>
            <option value="minggu">Minggu ke-…</option>
          </select>
        </label>
        {scope === "minggu" && (
          <select
            value={minggu}
            onChange={(e) => setMinggu(Number(e.target.value))}
            className="rounded-lg border px-2 py-2 text-sm"
          >
            {monthWeeks(p.bulan).map((w) => (
              <option key={w.index} value={w.index}>
                Minggu {w.index} ({w.start.slice(8)}–{w.end.slice(8)})
              </option>
            ))}
          </select>
        )}
        <button
          disabled={p.pending || !range}
          onClick={async () =>
            range &&
            (!draft ||
              (await tanya(
                "Draft di rentang pilihan akan disusun ulang, termasuk perubahan manual. Jadwal terbit tetap dipertahankan. Lanjutkan?",
              ))) &&
            p.jalankan(() =>
              generateJadwal(p.outlet.id, range.start, range.end),
            )
          }
          className="rounded-lg bg-matur-500 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
        >
          {p.pending ? "Memproses…" : "Susun draft otomatis"}
        </button>
        <button
          disabled={p.pending || !draft}
          onClick={async () =>
            (await tanya(
              `Terbitkan ${draft} jadwal draft bulan ini? Staf akan melihatnya.`,
            )) && p.jalankan(() => terbitkanJadwal(p.outlet.id, start, end))
          }
          className="rounded-lg bg-green-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
        >
          Terbitkan{draft ? ` (${draft})` : ""}
        </button>
        {!!draft && (
          <button
            disabled={p.pending}
            onClick={async () =>
              (await tanya("Hapus semua draft bulan ini?")) &&
              p.jalankan(() => hapusDraft(p.outlet.id, start, end))
            }
            className="rounded-lg border border-red-300 px-3 py-2 text-sm text-red-700"
          >
            Hapus draft
          </button>
        )}
        {!range && (
          <p className="w-full text-xs text-stone-500">
            Cakupan ini tidak berlaku untuk bulan yang dipilih.
          </p>
        )}
      </div>
      <p className="flex flex-wrap gap-3 text-xs text-stone-500">
        <span>
          <span className="inline-block h-3 w-3 rounded border border-green-600 bg-green-50 align-middle" />{" "}
          terbit
        </span>
        <span>
          <span className="inline-block h-3 w-3 rounded border border-dashed border-matur-500 bg-matur-50 align-middle" />{" "}
          draft
        </span>
        <span>
          <span className="inline-block h-3 w-3 rounded bg-red-100 align-middle" />{" "}
          kurang orang
        </span>
        <span>
          ✏️ ubah · 👤− lepas/batalkan · pilih staf lalu 👤+ untuk menambah ke shift · kotak hijau untuk libur/izin/sakit
          {sudahTerbit ? " (langsung terbit)" : " (sebagai draft)"}.
        </span>
      </p>
      <TampilanJadwal
        dates={dates}
        bulan={p.bulan}
        today={today}
        shifts={tampilShift}
        semuaShift={p.shifts}
        jadwal={p.jadwal}
        staf={p.staf}
        libur={libur}
        izinHari={izinHari}
        pilih={tanggalPilih}
        setPilih={setTanggalPilih}
        kartuHari={kartuHari}
      />
      {p.jadwal.length > 0 && (
        <GrafikShift shifts={tampilShift} semuaShift={p.shifts} jadwal={p.jadwal} staf={p.staf} rekapLibur={rekap} />
      )}
      {p.jadwal.length > 0 && (
        <section className="rounded-2xl border border-matur-200 bg-white p-3">
          <h3 className="mb-1 font-bold">🌴 Jadwal libur bulan ini</h3>
          <p className="mb-2 text-xs text-stone-500">
            Hari tanpa shift pada tanggal yang sudah dijadwalkan (izin/sakit
            dihitung terpisah). Jatah libur diatur di tab Staf.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-stone-500">
                <tr>
                  <th className="py-1">Staf</th>
                  <th>Hari libur</th>
                  <th className="text-right">Jumlah</th>
                </tr>
              </thead>
              <tbody>
                {p.staf.map((st) => {
                  const xs = rekap.get(st.id) ?? [];
                  return (
                    <tr key={st.id} className="border-t align-top">
                      <td className="whitespace-nowrap py-1.5 pr-3 font-medium">
                        {st.nama}
                      </td>
                      <td className="py-1.5">
                        <div className="flex flex-wrap gap-1">
                          {xs.map((t) => (
                            <span
                              key={t}
                              className="rounded bg-emerald-50 px-1.5 text-xs text-emerald-800"
                            >
                              {WEEKDAY_LABELS[weekdayIndex(t)]}{" "}
                              {Number(t.slice(8))}
                            </span>
                          ))}
                          {!xs.length && (
                            <span className="text-xs text-stone-400">—</span>
                          )}
                        </div>
                      </td>
                      <td className="text-right tabular-nums">{xs.length}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {jour && (
        <Modal title={`Kelola jadwal · ${jour}`} onClose={() => setJour(null)}>
          <p className="mb-3 text-sm text-stone-500">
            {p.outlet.nama} · Pilih orang untuk mengubah jadwal, atau tambahkan
            jadwal/libur.
          </p>
          <button
            type="button"
            onClick={() => {
              setAjout(jour);
              setJour(null);
            }}
            className="mb-3 w-full rounded-xl bg-kopi-900 p-3 font-semibold text-white"
          >
            + Tambah jadwal / libur / izin
          </button>
          <div className="space-y-2">
            {p.jadwal
              .filter((j) => j.tanggal === jour)
              .map((j) => (
                <button
                  type="button"
                  key={j.id}
                  onClick={() => {
                    editRow(j);
                    setJour(null);
                  }}
                  className="flex w-full items-center justify-between rounded-xl border p-3 text-left text-sm"
                >
                  <span>
                    <b className="block">{nama.get(j.pengguna_id) ?? "Staf"}</b>
                    {namaShift.get(j.shift_id)} ·{" "}
                    {p.shifts.find((s) => s.id === j.shift_id)?.jam_mulai}–
                    {p.shifts.find((s) => s.id === j.shift_id)?.jam_selesai} ·{" "}
                    {j.status}
                  </span>
                  <span className="font-semibold text-matur-700">Ubah ›</span>
                </button>
              ))}
            {!p.jadwal.some((j) => j.tanggal === jour) && (
              <p className="text-sm text-stone-500">
                Belum ada penugasan pada tanggal ini.
              </p>
            )}
            {(izinHari.get(jour) ?? []).map((i) => (
              <button
                type="button"
                key={i.id}
                onClick={() => {
                  setIzinAksi({ i, alasan: "" });
                  setJour(null);
                }}
                className="w-full rounded-xl bg-sky-50 p-3 text-left text-sm"
              >
                {nama.get(i.pengguna_id)} · {JENIS_IZIN[i.jenis]} · {i.status} ·
                Kelola ›
              </button>
            ))}
          </div>
        </Modal>
      )}
      {ajout && (
        <TambahHarian
          p={p}
          tanggal={ajout}
          close={() => setAjout(null)}
          aktif={aktif}
          terbit={sudahTerbit}
        />
      )}

      {edit && (
        <Modal
          onClose={() => !p.pending && setEdit(null)}
          title={`Ubah jadwal · ${nama.get(edit.j.pengguna_id) ?? "?"} · ${WEEKDAY_LABELS[weekdayIndex(edit.j.tanggal)]} ${Number(edit.j.tanggal.slice(8))}`}
        >
          <div className="space-y-3 text-sm">
            <Pesan r={p.pesan} />
            <label className="block font-semibold">
              Tanggal kerja
              <input
                type="date"
                value={edit.tanggal}
                disabled={p.pending}
                onChange={(e) => setEdit({ ...edit, tanggal: e.target.value })}
                className="mt-1 w-full rounded-lg border p-2"
              />
            </label>
            <p className="text-xs text-stone-500">
              Sekarang: <b>{namaShift.get(edit.j.shift_id)}</b> ·{" "}
              {edit.j.status === "terbit"
                ? "sudah terbit (staf melihat perubahan)"
                : "draft"}
            </p>
            <label className="block font-semibold">
              Pindah ke shift
              <div className="mt-1 flex flex-wrap gap-1.5">
                {aktif.map((x) => (
                  <button
                    key={x.id}
                    onClick={() =>
                      setEdit({
                        ...edit,
                        shiftId: x.id,
                        mulai: x.jam_mulai,
                        selesai: x.jam_selesai,
                      })
                    }
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${edit.shiftId === x.id ? "border-kopi-900 bg-kopi-900 text-white" : "border-stone-300"}`}
                  >
                    {x.nama} {x.jam_mulai}–{x.jam_selesai}
                  </button>
                ))}
              </div>
            </label>
            <label className="flex items-center gap-2 rounded-xl bg-amber-50 p-3">
              <input
                type="checkbox"
                checked={edit.khusus}
                onChange={(e) => setEdit({ ...edit, khusus: e.target.checked })}
              />
              Jam khusus untuk penugasan tanggal ini saja
            </label>
            {edit.khusus && (
              <div className="grid grid-cols-2 gap-2">
                <label>
                  Mulai
                  <input
                    type="time"
                    value={edit.mulai}
                    onChange={(e) =>
                      setEdit({ ...edit, mulai: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border p-2"
                  />
                </label>
                <label>
                  Selesai
                  <input
                    type="time"
                    value={edit.selesai}
                    onChange={(e) =>
                      setEdit({ ...edit, selesai: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border p-2"
                  />
                </label>
                <p className="col-span-2 text-xs text-stone-500">
                  Jam selesai lebih awal berarti selesai keesokan hari.
                </p>
              </div>
            )}
            <label className="block font-semibold">
              Orang yang bertugas (ganti / pengganti)
              <select
                value={edit.penggunaId}
                onChange={(e) =>
                  setEdit({ ...edit, penggunaId: e.target.value })
                }
                className="mt-1 block w-full rounded-lg border px-3 py-2 font-normal"
              >
                {p.staf.map((st) => {
                  const izinSt = (izinHari.get(edit.tanggal) ?? []).find(
                    (i) => i.pengguna_id === st.id && i.status === "disetujui",
                  );
                  const lain = p.jadwal
                    .filter(
                      (x) =>
                        x.tanggal === edit.j.tanggal &&
                        x.pengguna_id === st.id &&
                        x.id !== edit.j.id,
                    )
                    .map((x) => namaShift.get(x.shift_id));
                  return (
                    <option key={st.id} value={st.id} disabled={!!izinSt}>
                      {st.nama}
                      {izinSt
                        ? ` — ${JENIS_IZIN[izinSt.jenis].toLowerCase()}`
                        : lain.length
                          ? ` — sudah di shift ${lain.join(", ")}`
                          : ""}
                    </option>
                  );
                })}
              </select>
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                onClick={() => setEdit(null)}
                className="rounded-lg border px-4 py-2"
              >
                Batal
              </button>
              <button
                disabled={p.pending || !edit.tanggal}
                onClick={() => {
                  const e = edit;
                  p.jalankan(
                    () =>
                      kelolaJadwalHarian({
                        aksi: "simpan",
                        outlet_id: p.outlet.id,
                        id: e.j.id,
                        versi: e.j.versi ?? 0,
                        shift_id: e.shiftId,
                        pengguna_id: e.penggunaId,
                        tanggal: e.tanggal,
                        khusus: e.khusus,
                        mulai: e.mulai,
                        selesai: e.selesai,
                      }),
                    () => setEdit(null),
                  );
                }}
                className="rounded-lg bg-kopi-900 px-4 py-2 font-semibold text-white disabled:opacity-40"
              >
                Simpan perubahan
              </button>
            </div>
            <div className="border-t pt-3">
              <p className="mb-1.5 text-xs font-semibold text-stone-500">
                Atau
              </p>
              <div className="flex flex-wrap gap-1.5">
                {(["libur", "izin", "sakit"] as const).map((jn) => (
                  <button
                    key={jn}
                    disabled={p.pending}
                    onClick={async () => {
                      const e = edit;
                      if (
                        !(await tanya(
                          `Tandai ${nama.get(e.j.pengguna_id)} ${JENIS_IZIN[jn].toLowerCase()} pada ${e.j.tanggal}? Semua shift orang itu di tanggal tsb dilepas.`,
                        ))
                      )
                        return;
                      p.jalankan(
                        () =>
                          catatIzinStaf(
                            p.outlet.id,
                            e.j.pengguna_id,
                            jn,
                            e.j.tanggal,
                            jn === "libur" ? "" : `Dicatat HRD/SPV`,
                          ),
                        () => setEdit(null),
                      );
                    }}
                    className="rounded-lg border border-sky-300 px-3 py-1.5 text-xs font-semibold text-sky-700"
                  >
                    🌴 Tandai {JENIS_IZIN[jn].toLowerCase()}
                  </button>
                ))}
                <button
                  disabled={p.pending}
                  onClick={async () => {
                    const e = edit;
                    if (
                      !(await tanya(
                        `Hapus ${nama.get(e.j.pengguna_id)} dari ${namaShift.get(e.j.shift_id)} ${e.j.tanggal}?`,
                      ))
                    )
                      return;
                    p.jalankan(
                      () =>
                        kelolaJadwalHarian({
                          aksi: "hapus",
                          outlet_id: p.outlet.id,
                          id: e.j.id,
                          versi: e.j.versi ?? 0,
                        }),
                      () => setEdit(null),
                    );
                  }}
                  className="ml-auto rounded-lg border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-700"
                >
                  🗑 Hapus dari jadwal
                </button>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {liburAksi && (
        <ModalLibur
          a={liburAksi}
          set={setLiburAksi}
          p={p}
          aktif={aktif}
          nama={nama}
          namaShift={namaShift}
          sudahTerbit={sudahTerbit}
          izinLibur={
            (izinHari.get(liburAksi.d) ?? []).find(
              (i) =>
                i.pengguna_id === liburAksi.id &&
                i.jenis === "libur" &&
                i.status === "disetujui",
            ) ?? null
          }
          liburMap={libur}
        />
      )}

      {izinAksi && (
        <Modal
          onClose={() => !p.pending && setIzinAksi(null)}
          title={`${JENIS_IZIN[izinAksi.i.jenis]} · ${nama.get(izinAksi.i.pengguna_id) ?? "?"} · ${izinAksi.i.tanggal}`}
        >
          <div className="space-y-3 text-sm">
            <Pesan r={p.pesan} />
            <p>
              Status:{" "}
              <b>
                {izinAksi.i.status === "menunggu"
                  ? "menunggu persetujuan"
                  : "disetujui"}
              </b>
              {izinAksi.i.alasan && (
                <span className="block text-xs text-stone-500">
                  Alasan: {izinAksi.i.alasan}
                </span>
              )}
            </p>
            {izinAksi.i.status === "menunggu" && (
              <input
                value={izinAksi.alasan}
                onChange={(e) =>
                  setIzinAksi({ ...izinAksi, alasan: e.target.value })
                }
                placeholder="Alasan bila ditolak"
                className="w-full rounded-lg border px-3 py-2"
              />
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button
                onClick={() => setIzinAksi(null)}
                className="rounded-lg border px-4 py-2"
              >
                Tutup
              </button>
              {izinAksi.i.status === "menunggu" ? (
                <>
                  <button
                    disabled={p.pending || !izinAksi.alasan.trim()}
                    onClick={() => {
                      const x = izinAksi;
                      p.jalankan(
                        () => putusIzin(x.i.id, false, x.alasan),
                        () => setIzinAksi(null),
                      );
                    }}
                    className="rounded-lg border border-red-300 px-4 py-2 text-red-700 disabled:opacity-40"
                  >
                    Tolak
                  </button>
                  <button
                    disabled={p.pending}
                    onClick={() => {
                      const x = izinAksi;
                      p.jalankan(
                        () => putusIzin(x.i.id, true, ""),
                        () => setIzinAksi(null),
                      );
                    }}
                    className="rounded-lg bg-green-700 px-4 py-2 font-semibold text-white"
                  >
                    Setujui
                  </button>
                </>
              ) : (
                <button
                  disabled={p.pending}
                  onClick={async () => {
                    const x = izinAksi;
                    if (
                      !(await tanya(
                        "Batalkan izin/libur ini? Jadwalnya perlu ditambahkan lagi bila orang itu jadi masuk.",
                      ))
                    )
                      return;
                    p.jalankan(
                      () => batalIzinAtasan(x.i.id),
                      () => setIzinAksi(null),
                    );
                  }}
                  className="rounded-lg border border-red-300 px-4 py-2 text-red-700"
                >
                  Batalkan {JENIS_IZIN[izinAksi.i.jenis].toLowerCase()}
                </button>
              )}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

type LiburAksi = {
  d: string;
  id: string;
  mode: "menu" | "masuk" | "ganti" | "pindah";
  shiftId: string;
  ganti?: string;
  ke?: string;
};

const labelTgl = (t: string) =>
  `${WEEKDAY_LABELS[weekdayIndex(t)]} ${Number(t.slice(8))}`;

/** Edit hari libur: jadikan masuk (✕), ganti orang yang libur, atau pindahkan libur ke tanggal lain. */
function ModalLibur({
  a,
  set,
  p,
  aktif,
  nama,
  namaShift,
  sudahTerbit,
  izinLibur,
  liburMap,
}: {
  a: LiburAksi;
  set: (v: LiburAksi | null) => void;
  p: Props & Aksi;
  aktif: Shift[];
  nama: Map<string, string>;
  namaShift: Map<string, string>;
  sudahTerbit: boolean;
  izinLibur: Izin | null;
  liburMap: Map<string, string[]>;
}) {
  const orang = nama.get(a.id) ?? "?";
  // jadwal orang lain di hari ini (calon "ganti orang yang libur")
  const kerjaHariIni = p.jadwal.filter(
    (j) => j.tanggal === a.d && j.pengguna_id !== a.id,
  );
  // tanggal lain bulan ini saat orang ini masuk & belum libur (tujuan "pindah libur")
  const kerjaSaya = p.jadwal
    .filter(
      (j) =>
        j.pengguna_id === a.id &&
        j.tanggal !== a.d &&
        !(liburMap.get(j.tanggal) ?? []).includes(a.id),
    )
    .sort((x, y) => x.tanggal.localeCompare(y.tanggal));
  const tujuan = kerjaSaya.find((j) => j.tanggal === a.ke);
  const btnPilih = (on: boolean) =>
    `rounded-xl border px-3 py-2 text-left text-sm font-semibold transition ${on ? "border-kopi-900 bg-kopi-900 text-white" : "border-stone-200 bg-white hover:border-matur-300"}`;
  const tutup = () => set(null);
  return (
    <Modal
      title={`🌴 ${orang} libur · ${labelTgl(a.d)}`}
      onClose={() => !p.pending && tutup()}
    >
      <div className="space-y-4 text-sm">
        <Pesan r={p.pesan} />
        {izinLibur && (
          <p className="rounded-lg bg-sky-50 px-3 py-2 text-xs text-sky-800">
            Libur ini tercatat sebagai pengajuan/izin libur yang sudah
            disetujui. Mengubahnya akan membatalkan catatan libur tersebut.
          </p>
        )}

        {a.mode === "menu" && (
          <div className="grid gap-2">
            <button
              onClick={() => set({ ...a, mode: "masuk" })}
              className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-white p-3 text-left hover:border-matur-300"
            >
              <span className="grid size-10 place-items-center rounded-xl bg-red-50 text-lg">
                ✕
              </span>
              <span>
                <b className="block text-kopi-900">
                  Hapus libur · jadikan masuk
                </b>
                <span className="text-xs text-stone-500">
                  {orang} masuk kerja di tanggal ini, pilih shift-nya.
                </span>
              </span>
            </button>
            <button
              disabled={!kerjaHariIni.length}
              onClick={() =>
                set({ ...a, mode: "ganti", ganti: kerjaHariIni[0]?.id })
              }
              className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-white p-3 text-left hover:border-matur-300 disabled:opacity-40"
            >
              <span className="grid size-10 place-items-center rounded-xl bg-amber-50 text-lg">
                🔄
              </span>
              <span>
                <b className="block text-kopi-900">Ganti orang yang libur</b>
                <span className="text-xs text-stone-500">
                  {orang} menggantikan shift rekan; rekan itu yang libur.
                </span>
              </span>
            </button>
            <button
              disabled={!kerjaSaya.length}
              onClick={() =>
                set({ ...a, mode: "pindah", ke: kerjaSaya[0]?.tanggal })
              }
              className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-white p-3 text-left hover:border-matur-300 disabled:opacity-40"
            >
              <span className="grid size-10 place-items-center rounded-xl bg-emerald-50 text-lg">
                📅
              </span>
              <span>
                <b className="block text-kopi-900">
                  Pindahkan libur ke tanggal lain
                </b>
                <span className="text-xs text-stone-500">
                  Masuk di tanggal ini, libur di tanggal pilihan.
                </span>
              </span>
            </button>
          </div>
        )}

        {a.mode === "masuk" && (
          <div className="space-y-2">
            <p className="font-semibold text-kopi-900">Masuk di shift</p>
            <div className="flex flex-wrap gap-2">
              {aktif.map((x) => (
                <button
                  key={x.id}
                  onClick={() => set({ ...a, shiftId: x.id })}
                  className={btnPilih(a.shiftId === x.id)}
                >
                  {x.nama}{" "}
                  <span className="font-normal opacity-80">
                    {x.jam_mulai}–{x.jam_selesai}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {a.mode === "ganti" && (
          <div className="space-y-2">
            <p className="font-semibold text-kopi-900">
              Siapa yang jadi libur?
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {kerjaHariIni.map((j) => (
                <button
                  key={j.id}
                  onClick={() => set({ ...a, ganti: j.id })}
                  className={btnPilih(a.ganti === j.id)}
                >
                  {nama.get(j.pengguna_id) ?? "?"}
                  <span className="block text-xs font-normal opacity-80">
                    shift {namaShift.get(j.shift_id)} → diisi {namaDepan(orang)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {a.mode === "pindah" && (
          <div className="space-y-2">
            <p className="font-semibold text-kopi-900">
              Libur dipindah ke tanggal
            </p>
            <div className="flex max-h-48 flex-wrap gap-2 overflow-y-auto">
              {kerjaSaya.map((j) => (
                <button
                  key={j.id}
                  onClick={() => set({ ...a, ke: j.tanggal })}
                  className={btnPilih(a.ke === j.tanggal)}
                >
                  {labelTgl(j.tanggal)}{" "}
                  <span className="font-normal opacity-80">
                    · {namaShift.get(j.shift_id)}
                  </span>
                </button>
              ))}
            </div>
            {tujuan && (
              <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                {namaDepan(orang)} masuk <b>{labelTgl(a.d)}</b> (shift{" "}
                {namaShift.get(tujuan.shift_id)}) dan libur{" "}
                <b>{labelTgl(tujuan.tanggal)}</b>.
              </p>
            )}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
          <button
            onClick={() =>
              a.mode === "menu" ? tutup() : set({ ...a, mode: "menu" })
            }
            className="rounded-lg border px-4 py-2"
          >
            {a.mode === "menu" ? "Tutup" : "← Kembali"}
          </button>
          {a.mode !== "menu" && (
            <button
              disabled={
                p.pending ||
                (a.mode === "masuk" && !a.shiftId) ||
                (a.mode === "ganti" && !a.ganti) ||
                (a.mode === "pindah" && !tujuan)
              }
              onClick={() => {
                const j =
                  a.mode === "ganti"
                    ? kerjaHariIni.find((x) => x.id === a.ganti)
                    : tujuan;
                p.jalankan(
                  () =>
                    kelolaJadwalHarian({
                      aksi:
                        a.mode === "masuk"
                          ? "libur_masuk"
                          : a.mode === "ganti"
                            ? "libur_ganti"
                            : "libur_pindah",
                      outlet_id: p.outlet.id,
                      pengguna_id: a.id,
                      tanggal: a.d,
                      shift_id: a.shiftId,
                      id: j?.id,
                      versi: j?.versi,
                      terbit: sudahTerbit,
                    }),
                  tutup,
                );
              }}
              className="rounded-lg bg-kopi-900 px-4 py-2 font-semibold text-white disabled:opacity-40"
            >
              Simpan
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

function ShiftTab(p: Props & Aksi) {
  const [baru, setBaru] = useState(false);
  return (
    <div className="space-y-3">
      <PosisiPanel {...p} />
      <p className="text-sm text-stone-500">
        Jam operasional {p.outlet.nama}: <b>{p.outlet.jam ?? "belum diisi"}</b>.
        Shift tidak dihapus, cukup dinonaktifkan agar riwayat jadwal tetap utuh.
        Jam selesai lebih kecil dari jam mulai berarti selesai keesokan hari.
      </p>
      {!p.shifts.length && (
        <button
          disabled={p.pending}
          onClick={() => p.jalankan(() => isiShiftStandar(p.outlet.id))}
          className="rounded-lg bg-matur-500 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
        >
          Isi 3 shift standar dari jam operasional
        </button>
      )}
      <div className="space-y-2">
        {p.shifts
          .filter((s) => !s.induk_shift_id)
          .map((s) => (
            <BarisShift
              key={
                s.id +
                s.jam_mulai +
                s.jam_selesai +
                s.min_orang +
                s.aktif +
                s.nama
              }
              outletId={p.outlet.id}
              s={s}
              {...p}
            />
          ))}
        {baru && (
          <BarisShift
            outletId={p.outlet.id}
            s={{
              id: "",
              nama: "",
              jam_mulai: "08:00",
              jam_selesai: "16:00",
              min_orang: 1,
              urutan: p.shifts.length + 1,
              aktif: true,
            }}
            {...p}
            onDone={() => setBaru(false)}
          />
        )}
      </div>
      {!baru && (
        <button
          onClick={() => setBaru(true)}
          className="rounded-lg border border-matur-300 px-4 py-2 text-sm font-semibold hover:bg-matur-50"
        >
          + Tambah shift
        </button>
      )}
    </div>
  );
}

function BarisShift({
  outletId,
  s,
  pending,
  jalankan,
  onDone,
}: { outletId: string; s: Shift; onDone?: () => void } & Aksi) {
  const [v, setV] = useState(s);
  const ubah = JSON.stringify(v) !== JSON.stringify(s) || !s.id;
  const cls = "mt-1 w-full rounded-lg border px-2 py-1.5";
  return (
    <div
      className={`grid grid-cols-2 items-end gap-2 rounded-xl border bg-white p-3 text-sm sm:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto] ${v.aktif ? "border-matur-200" : "border-stone-200 opacity-70"}`}
    >
      <label className="col-span-2 sm:col-span-1">
        <span className="text-xs text-stone-500">Nama</span>
        <input
          value={v.nama}
          onChange={(e) => setV({ ...v, nama: e.target.value })}
          placeholder="mis. Pagi"
          className={cls}
        />
      </label>
      <label>
        <span className="text-xs text-stone-500">Mulai</span>
        <input
          type="time"
          value={v.jam_mulai}
          onChange={(e) => setV({ ...v, jam_mulai: e.target.value })}
          className={cls}
        />
      </label>
      <label>
        <span className="text-xs text-stone-500">Selesai</span>
        <input
          type="time"
          value={v.jam_selesai}
          onChange={(e) => setV({ ...v, jam_selesai: e.target.value })}
          className={cls}
        />
      </label>
      <label>
        <span className="text-xs text-stone-500">Min. orang</span>
        <input
          type="number"
          min={0}
          max={50}
          value={v.min_orang}
          onChange={(e) => setV({ ...v, min_orang: Number(e.target.value) })}
          className={cls}
        />
      </label>
      <label className="flex items-center gap-2 pb-2">
        <input
          type="checkbox"
          checked={v.aktif}
          onChange={(e) => setV({ ...v, aktif: e.target.checked })}
        />{" "}
        Aktif
      </label>
      <div className="col-span-2 flex gap-2 sm:col-span-1">
        <button
          disabled={pending || !ubah}
          onClick={() => {
            jalankan(() =>
              simpanShift(outletId, { ...v, id: s.id || undefined }),
            );
            onDone?.();
          }}
          className="rounded-lg bg-matur-500 px-3 py-1.5 font-semibold text-white disabled:opacity-40"
        >
          Simpan
        </button>
        {onDone && (
          <button onClick={onDone} className="rounded-lg px-2 text-stone-500">
            Batal
          </button>
        )}
      </div>
    </div>
  );
}

function StafTab(p: Props & Aksi) {
  const jumlah = new Map<string, number>();
  for (const j of p.jadwal)
    jumlah.set(j.pengguna_id, (jumlah.get(j.pengguna_id) ?? 0) + 1);
  if (!p.staf.length)
    return (
      <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
        Belum ada kasir/barista aktif di {p.outlet.nama}. Tambahkan lewat menu{" "}
        <Link href="/pengguna" className="font-semibold underline">
          Akun Kasir & Barista
        </Link>
        .
      </p>
    );
  return (
    <div className="space-y-2">
      <p className="text-sm text-stone-500">
        Jatah libur per minggu dipakai saat menyusun draft. Bawaan perusahaan:{" "}
        {p.aturan.jatah_libur_default} hari/minggu.
      </p>
      {p.staf.map((s) => (
        <div
          key={s.id}
          className="flex flex-wrap items-center gap-3 rounded-xl border border-matur-200 bg-white p-3 text-sm"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-matur-100 text-sm font-bold text-matur-800" aria-hidden>
            {inisial(s.nama)}
          </span>
          <div className="min-w-40 flex-1">
            <p className="font-semibold">{s.nama}</p>
            <p className="text-xs capitalize text-stone-500">
              {s.peran.replaceAll(",", " · ")} · {jumlah.get(s.id) ?? 0} shift
              bulan ini
            </p>
          </div>
          <label className="text-xs text-stone-500">
            Libur/minggu{" "}
            <select
              defaultValue={String(s.jatah_libur)}
              disabled={p.pending}
              onChange={(e) =>
                p.jalankan(() =>
                  aturJatahLibur(
                    p.outlet.id,
                    s.id,
                    e.target.value === "" ? null : Number(e.target.value),
                  ),
                )
              }
              className="ml-1 rounded-lg border px-2 py-1 text-sm text-stone-900"
            >
              <option value="">Bawaan ({p.aturan.jatah_libur_default})</option>
              {[0, 1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>
                  {n} hari
                </option>
              ))}
            </select>
          </label>
        </div>
      ))}
    </div>
  );
}

function AturanTab({
  aturan,
  pending,
  jalankan,
}: { aturan: AturanSdm } & Aksi) {
  const [v, setV] = useState({
    toleransi: aturan.toleransi_telat_menit,
    jatah: aturan.jatah_libur_default,
    izinMin: aturan.izin_min_hari,
    liburDibuka: aturan.libur_mingguan_dibuka,
  });
  const cls = "mt-1 w-full rounded-lg border px-3 py-2";
  return (
    <div className="max-w-lg space-y-3 rounded-2xl border border-matur-200 bg-white p-4 text-sm">
      <p className="text-stone-500">Berlaku untuk semua outlet.</p>
      <label className="block">
        Toleransi telat (menit)
        <input
          type="number"
          min={0}
          max={120}
          value={v.toleransi}
          onChange={(e) => setV({ ...v, toleransi: Number(e.target.value) })}
          className={cls}
        />
        <span className="text-xs text-stone-500">
          Absen masuk lewat dari jam mulai + toleransi dihitung telat.
        </span>
      </label>
      <label className="block">
        Jatah libur bawaan (hari/minggu)
        <input
          type="number"
          min={0}
          max={6}
          value={v.jatah}
          onChange={(e) => setV({ ...v, jatah: Number(e.target.value) })}
          className={cls}
        />
      </label>
      <label className="block">
        Izin mendadak minimal H-…
        <input
          type="number"
          min={0}
          max={30}
          value={v.izinMin}
          onChange={(e) => setV({ ...v, izinMin: Number(e.target.value) })}
          className={cls}
        />
        <span className="text-xs text-stone-500">
          Sakit boleh diajukan untuk hari ini. HRD/SPV tetap bisa mencatat izin
          kapan saja.
        </span>
      </label>
      <label className="flex items-start gap-2 rounded-lg bg-matur-50 p-3">
        <input
          type="checkbox"
          checked={v.liburDibuka}
          onChange={(e) => setV({ ...v, liburDibuka: e.target.checked })}
          className="mt-1"
        />
        <span>
          <b>Buka pengajuan libur mingguan</b>
          <br />
          <span className="text-xs text-stone-500">
            Nyalakan saat menyusun jadwal bulan depan, agar staf bisa memilih
            hari liburnya. Libur yang disetujui menjadi masukan susun otomatis.
          </span>
        </span>
      </label>
      <button
        disabled={pending}
        onClick={() => jalankan(() => aturSdm(v))}
        className="rounded-lg bg-matur-500 px-4 py-2 font-bold text-white disabled:opacity-50"
      >
        Simpan aturan
      </button>
    </div>
  );
}


// ---------- Tampilan kalender Bulanan / Mingguan ----------
const WARNA_SHIFT = [
  { chip: "bg-sky-100 text-sky-900", titik: "bg-sky-500", garis: "border-sky-400" },
  { chip: "bg-amber-100 text-amber-900", titik: "bg-amber-500", garis: "border-amber-400" },
  { chip: "bg-violet-100 text-violet-900", titik: "bg-violet-500", garis: "border-violet-400" },
  { chip: "bg-emerald-100 text-emerald-900", titik: "bg-emerald-500", garis: "border-emerald-400" },
  { chip: "bg-rose-100 text-rose-900", titik: "bg-rose-500", garis: "border-rose-400" },
  { chip: "bg-teal-100 text-teal-900", titik: "bg-teal-500", garis: "border-teal-400" },
];
const warnaShift = (i: number) =>
  WARNA_SHIFT[(i < 0 ? 0 : i) % WARNA_SHIFT.length];
const IKON_POSISI: Record<string, string> = { bar: "☕", barista: "☕", kitchen: "🍳", dapur: "🍳", kasir: "💵", floor: "🧹", runner: "🏃" };
export function ikonPosisi(n: string) {
  return IKON_POSISI[n.trim().toLowerCase()] ?? "📍";
}

function PosisiPanel(p: Props & Aksi) {
  const [daftar, setDaftar] = useState(p.outlet.posisi.map((x) => ({ nama: x.nama, min: String(x.min) })));
  const ubah = (i: number, v: Partial<{ nama: string; min: string }>) => setDaftar(daftar.map((x, k) => (k === i ? { ...x, ...v } : x)));
  return (
    <div className="rounded-2xl border border-matur-100 bg-white p-3">
      <p className="text-sm font-bold text-kopi-900">📍 Posisi kerja per shift</p>
      <p className="mb-2 text-xs text-stone-500">
        Tiap orang di jadwal diberi posisi (mis. Bar, Kitchen). Minimal = jumlah orang yang dibutuhkan per shift; kurang dari itu ditandai ⚠️. Orang yang ditambahkan ke jadwal otomatis memakai posisi terakhirnya.
      </p>
      <div className="space-y-1.5">
        {daftar.map((x, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="w-6 text-center">{ikonPosisi(x.nama)}</span>
            <input value={x.nama} onChange={(e) => ubah(i, { nama: e.target.value })} placeholder="Nama posisi" className="min-w-0 flex-1 rounded-lg border border-stone-200 px-2 py-1.5 text-sm" />
            <label className="flex items-center gap-1 text-xs text-stone-500">
              min
              <input type="number" min={0} max={20} value={x.min} onChange={(e) => ubah(i, { min: e.target.value })} className="w-14 rounded-lg border border-stone-200 px-2 py-1.5 text-sm" />
            </label>
            <button type="button" onClick={() => setDaftar(daftar.filter((_, k) => k !== i))} className="text-xs font-semibold text-red-700 hover:underline">Hapus</button>
          </div>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" onClick={() => setDaftar([...daftar, { nama: "", min: "0" }])} className="rounded-lg border border-matur-200 px-3 py-1.5 text-sm font-semibold text-kopi-800">+ Tambah posisi</button>
        <button
          type="button"
          disabled={p.pending}
          onClick={() => p.jalankan(() => aturPosisiOutlet(p.outlet.id, daftar.filter((x) => x.nama.trim()).map((x) => ({ nama: x.nama.trim(), min: Number(x.min) || 0 }))))}
          className="rounded-lg bg-matur-500 px-3 py-1.5 text-sm font-bold text-white disabled:opacity-50"
        >
          Simpan posisi
        </button>
      </div>
    </div>
  );
}

function inisial(n: string) {
  const kata = n.trim().split(/\s+/).filter(Boolean);
  if (!kata.length) return "?";
  if (kata.length === 1) return kata[0].slice(0, 2).toUpperCase();
  return (kata[0][0] + kata[1][0]).toUpperCase();
}
const labelPanjang = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });

function TampilanJadwal(p: {
  dates: string[];
  bulan: string;
  today: string;
  shifts: Shift[];
  semuaShift: Shift[];
  jadwal: Jadwal[];
  staf: Staf[];
  libur: Map<string, string[]>;
  izinHari: Map<string, Izin[]>;
  pilih: string;
  setPilih: (d: string) => void;
  kartuHari: (d: string) => React.ReactNode;
}) {
  const [mode, setMode] = useState<"bulan" | "minggu">("bulan");
  const weeks = monthWeeks(p.bulan);
  const [mi, setMi] = useState(() =>
    Math.max(
      0,
      weeks.findIndex((w) => p.pilih >= w.start && p.pilih <= w.end),
    ),
  );
  const urut = new Map(p.shifts.map((s, i) => [s.id, i]));
  const induk = new Map(
    p.semuaShift.map((s) => [s.id, s.induk_shift_id ?? s.id]),
  );
  const nama = new Map(p.staf.map((s) => [s.id, s.nama]));
  const perHari = new Map<string, { j: Jadwal; i: number }[]>();
  for (const j of p.jadwal) {
    const i = urut.get(induk.get(j.shift_id) ?? j.shift_id) ?? 0;
    perHari.set(j.tanggal, [...(perHari.get(j.tanggal) ?? []), { j, i }]);
  }
  for (const xs of perHari.values()) xs.sort((a, b) => a.i - b.i);
  const kurang = (d: string) =>
    p.shifts.some(
      (s) =>
        s.aktif &&
        (perHari.get(d) ?? []).filter((x) => p.shifts[x.i]?.id === s.id)
          .length < s.min_orang,
    );
  const minggu = weeks[Math.min(mi, weeks.length - 1)];
  const tombolMode = (m: "bulan" | "minggu", label: string) => (
    <button
      type="button"
      aria-pressed={mode === m}
      onClick={() => setMode(m)}
      className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${mode === m ? "bg-white text-kopi-900 shadow-sm" : "text-stone-500 hover:text-kopi-900"}`}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl bg-stone-100 p-1" role="group" aria-label="Tampilan jadwal">
          {tombolMode("bulan", "📅 Bulanan")}
          {tombolMode("minggu", "🗓️ Mingguan")}
        </div>
        <div className="flex flex-wrap gap-2 text-[11px] text-stone-600">
          {p.shifts.map((s, i) => (
            <span key={s.id} className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-white px-2 py-0.5">
              <span className={`size-2 rounded-full ${warnaShift(i).titik}`} />
              {s.nama} {s.jam_mulai.slice(0, 5)}–{s.jam_selesai.slice(0, 5)}
            </span>
          ))}
        </div>
      </div>

      {mode === "bulan" ? (
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="overflow-hidden rounded-2xl border border-matur-200 bg-white">
            <div className="grid grid-cols-7 border-b border-matur-100 bg-stone-50 text-center text-[11px] font-semibold uppercase tracking-wide text-stone-500">
              {WEEKDAY_LABELS.map((h, i) => (
                <div key={h} className={`py-2 ${i === 6 ? "text-red-500" : ""}`}>{h}</div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {Array.from({ length: weekdayIndex(p.dates[0]) }).map((_, i) => (
                <div key={`k${i}`} className="min-h-20 border-b border-r border-stone-100 bg-stone-50/50 sm:min-h-28" />
              ))}
              {p.dates.map((d) => {
                const isi = perHari.get(d) ?? [];
                const lb = p.libur.get(d)?.length ?? 0;
                const iz = p.izinHari.get(d)?.length ?? 0;
                const krg = isi.length > 0 && kurang(d);
                const dipilih = d === p.pilih;
                return (
                  <button
                    type="button"
                    key={d}
                    onClick={() => p.setPilih(d)}
                    aria-pressed={dipilih}
                    aria-label={`${labelPanjang(d)}, ${isi.length} jadwal`}
                    className={`group relative min-h-20 border-b border-r border-stone-100 p-1 text-left align-top transition hover:bg-amber-50/60 sm:min-h-28 sm:p-1.5 ${dipilih ? "bg-amber-50 ring-2 ring-inset ring-matur-400" : ""}`}
                  >
                    <span className="flex items-center justify-between">
                      <span
                        className={`grid size-6 place-items-center rounded-full text-xs font-bold ${d === p.today ? "bg-matur-600 text-white" : weekdayIndex(d) === 6 ? "text-red-500" : "text-kopi-900"}`}
                      >
                        {Number(d.slice(8))}
                      </span>
                      {krg && <span className="size-2 rounded-full bg-red-500" title="Kurang orang" />}
                    </span>
                    <span className="mt-1 flex flex-wrap gap-0.5">
                      {isi.slice(0, 8).map(({ j, i }) => (
                        <span
                          key={j.id}
                          title={`${nama.get(j.pengguna_id) ?? "?"} · ${p.shifts[i]?.nama ?? ""}`}
                          className={`grid h-5 min-w-5 place-items-center rounded-full px-1 text-[9px] font-bold sm:h-6 sm:min-w-6 sm:text-[10px] ${warnaShift(i).chip} ${j.status === "draft" ? "outline-1 outline-dashed outline-matur-500" : ""}`}
                        >
                          {inisial(nama.get(j.pengguna_id) ?? "?")}
                        </span>
                      ))}
                      {isi.length > 8 && (
                        <span className="grid h-5 place-items-center rounded-full bg-stone-200 px-1 text-[9px] font-bold text-stone-700 sm:h-6">
                          +{isi.length - 8}
                        </span>
                      )}
                    </span>
                    {(lb > 0 || iz > 0) && (
                      <span className="mt-0.5 hidden gap-1 text-[10px] text-stone-500 sm:flex">
                        {lb > 0 && <span>🌴{lb}</span>}
                        {iz > 0 && <span>📝{iz}</span>}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
          <aside className="space-y-2 lg:sticky lg:top-4 lg:self-start">
            <div className="rounded-2xl bg-gradient-to-br from-kopi-900 to-kopi-700 p-3 text-white">
              <p className="text-xs opacity-80">Jadwal tanggal</p>
              <p className="text-lg font-bold capitalize">{labelPanjang(p.pilih)}</p>
              <p className="text-xs opacity-80">
                {(perHari.get(p.pilih) ?? []).length} orang bertugas · {p.libur.get(p.pilih)?.length ?? 0} libur
              </p>
            </div>
            {p.dates.includes(p.pilih) ? (
              p.kartuHari(p.pilih)
            ) : (
              <p className="rounded-xl border border-dashed p-4 text-center text-sm text-stone-500">Pilih tanggal di kalender.</p>
            )}
          </aside>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-2xl border border-matur-200 bg-white p-2">
            <button
              type="button"
              disabled={mi <= 0}
              onClick={() => setMi((x) => x - 1)}
              className="rounded-lg px-3 py-1.5 text-sm font-semibold hover:bg-matur-50 disabled:opacity-30"
              aria-label="Minggu sebelumnya"
            >
              ‹ Sebelumnya
            </button>
            <p className="text-center text-sm font-bold text-kopi-900">
              Minggu ke-{minggu.index}
              <span className="block text-xs font-normal capitalize text-stone-500">
                {labelPanjang(minggu.start)} – {labelPanjang(minggu.end)}
              </span>
            </p>
            <button
              type="button"
              disabled={mi >= weeks.length - 1}
              onClick={() => setMi((x) => x + 1)}
              className="rounded-lg px-3 py-1.5 text-sm font-semibold hover:bg-matur-50 disabled:opacity-30"
              aria-label="Minggu berikutnya"
            >
              Berikutnya ›
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {p.dates.filter((d) => d >= minggu.start && d <= minggu.end).map((d) => p.kartuHari(d))}
          </div>
        </div>
      )}
    </div>
  );
}

const HEX_SHIFT = ["#0ea5e9", "#f59e0b", "#8b5cf6", "#10b981", "#f43f5e", "#14b8a6"];

/** Pembagian shift per staf dalam sebulan: membantu melihat beban yang adil/timpang. */
function GrafikShift(p: { shifts: Shift[]; semuaShift: Shift[]; jadwal: Jadwal[]; staf: Staf[]; rekapLibur: Map<string, string[]> }) {
  const induk = new Map(p.semuaShift.map((s) => [s.id, s.induk_shift_id ?? s.id]));
  const data = p.staf
    .map((st) => {
      const r: Record<string, string | number> = { nama: namaDepan(st.nama), libur: p.rekapLibur.get(st.id)?.length ?? 0 };
      let total = 0;
      for (const s of p.shifts) {
        const n = p.jadwal.filter((j) => j.pengguna_id === st.id && induk.get(j.shift_id) === s.id).length;
        r[s.id] = n;
        total += n;
      }
      r.total = total;
      return r;
    })
    .filter((r) => Number(r.total) > 0 || Number(r.libur) > 0)
    .sort((a, b) => Number(b.total) - Number(a.total));
  if (!data.length) return null;
  return (
    <ChartCard
      title="📊 Pembagian shift per staf"
      sub="Jumlah shift bulan ini per jenis shift, ditambah hari libur"
      rows={data.map((r) => ({ nama: String(r.nama), ...Object.fromEntries(p.shifts.map((s) => [s.nama, Number(r[s.id])])), libur: Number(r.libur), total: Number(r.total) }))}
      cols={[{ key: "nama", label: "Staf" }, ...p.shifts.map((s) => ({ key: s.nama, label: s.nama })), { key: "libur", label: "Libur" }, { key: "total", label: "Total shift" }]}
    >
      <div style={{ height: Math.max(180, data.length * 34 + 60) }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart layout="vertical" data={data} margin={{ left: 0, right: 16 }} accessibilityLayer>
            <CartesianGrid stroke="#ece9e2" horizontal={false} />
            <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
            <YAxis type="category" dataKey="nama" width={90} tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
            <Tooltip cursor={{ fill: "#fafaf9" }} />
            <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" />
            {p.shifts.map((s, i) => (
              <Bar key={s.id} dataKey={s.id} name={s.nama} stackId="a" fill={HEX_SHIFT[i % HEX_SHIFT.length]} maxBarSize={20} isAnimationActive={false} />
            ))}
            <Bar dataKey="libur" name="Libur" stackId="a" fill="#d6d3d1" radius={[0, 4, 4, 0]} maxBarSize={20} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}
