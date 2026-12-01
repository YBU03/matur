"use client";

import { useEffect, useRef, useState } from "react";
import { kompresFotoAbsen, type FotoAbsen } from "@/lib/kompres-foto-absen";

// Kamera depan langsung (getUserMedia) untuk selfie absen, dengan jam berjalan WIB (gaya Makaryo).
export function KameraSelfie({
  jenis,
  nama,
  onAmbil,
  onBatal,
  onGagal,
}: {
  jenis: "masuk" | "pulang";
  nama: string;
  onAmbil: (f: FotoAbsen) => void;
  onBatal: () => void;
  onGagal: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [siap, setSiap] = useState(false);
  const [memproses, setMemproses] = useState(false);
  const [error, setError] = useState("");
  const memprosesRef = useRef(false);
  const hidup = useRef(true);
  const [jam, setJam] = useState(new Date());

  useEffect(() => {
    let batal = false;
    hidup.current = true;
    (async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: "user",
            width: { ideal: 960 },
            height: { ideal: 960 },
          },
          audio: false,
        });
        if (batal) return s.getTracks().forEach((t) => t.stop());
        stream.current = s;
        if (video.current) {
          video.current.srcObject = s;
          await video.current.play();
          setSiap(true);
        }
      } catch {
        onGagal(); // izin kamera ditolak / tidak ada kamera → pakai pemilih foto biasa
      }
    })();
    const t = setInterval(() => setJam(new Date()), 1000);
    return () => {
      batal = true;
      hidup.current = false;
      clearInterval(t);
      stream.current?.getTracks().forEach((x) => x.stop());
    };
  }, [onGagal]);

  const jepret = async () => {
    if (memprosesRef.current) return;
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const sisi = Math.min(v.videoWidth, v.videoHeight);
    const c = document.createElement("canvas");
    c.width = c.height = Math.min(sisi, 960);
    const ctx = c.getContext("2d");
    if (!ctx) {
      setError("Perangkat belum dapat memproses foto.");
      return;
    }
    // cermin seperti pratinjau, potong persegi di tengah
    ctx.translate(c.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(
      v,
      (v.videoWidth - sisi) / 2,
      (v.videoHeight - sisi) / 2,
      sisi,
      sisi,
      0,
      0,
      c.width,
      c.height,
    );
    memprosesRef.current = true;
    setMemproses(true);
    setError("");
    try {
      const hasil = await kompresFotoAbsen(c);
      if (!hidup.current) return;
      stream.current?.getTracks().forEach((x) => x.stop());
      onAmbil(hasil);
    } catch (e) {
      if (hidup.current) setError((e as Error).message);
    } finally {
      memprosesRef.current = false;
      if (hidup.current) setMemproses(false);
    }
  };

  const waktu = jam.toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: "Asia/Jakarta",
  });
  const tanggal = jam.toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  });
  return (
    <div className="fixed inset-0 z-[90] flex flex-col items-center justify-center gap-4 bg-kopi-900 p-4 text-white">
      <p className="text-sm text-white/70">{nama}</p>
      <p className="text-5xl font-bold tabular-nums">{waktu}</p>
      <p className="text-sm capitalize text-white/80">{tanggal} · WIB</p>
      <div className="relative aspect-square w-full max-w-sm overflow-hidden rounded-3xl bg-black">
        <video
          ref={video}
          playsInline
          muted
          className="h-full w-full -scale-x-100 object-cover"
        />
        <div className="pointer-events-none absolute inset-[12%] rounded-[45%] border-4 border-white/70" />
        {!siap && (
          <p className="absolute inset-0 grid place-items-center text-sm text-white/70">
            Membuka kamera…
          </p>
        )}
      </div>
      <p className="text-xs text-white/70">Posisikan wajah di dalam bingkai</p>
      <p className="text-center text-xs text-white/70" role="status">
        {memproses
          ? "Mengompres foto…"
          : "Foto otomatis dikompres sebelum diunggah."}
      </p>
      {error && (
        <p role="alert" className="text-center text-sm text-red-200">
          {error}
        </p>
      )}
      <div className="flex w-full max-w-sm gap-2">
        <button
          disabled={memproses}
          onClick={onBatal}
          className="rounded-2xl border border-white/40 px-5 py-4 font-semibold"
        >
          Batal
        </button>
        <button
          disabled={!siap || memproses}
          onClick={() => void jepret()}
          className={`flex-1 rounded-2xl py-4 text-lg font-bold shadow disabled:opacity-50 ${jenis === "masuk" ? "bg-green-600" : "bg-amber-600"}`}
        >
          {jenis === "masuk" ? "📸 Clock In" : "📸 Clock Out"}
        </button>
      </div>
    </div>
  );
}
