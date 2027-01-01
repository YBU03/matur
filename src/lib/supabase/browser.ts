import { createBrowserClient } from "@supabase/ssr";

const buatBrowser = () => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
type Klien = ReturnType<typeof buatBrowser>;

// ---------- MariaDB (NEXT_PUBLIC_MATOER_DB=mysql): RPC/unggah lewat route server, realtime lewat satu SSE per tab ----------
type Pendengar = { topik: string; ubah: () => void; status?: (s: string) => void };
const pendengar = new Set<Pendengar>();
let es: EventSource | null = null;
let topikAktif = "";
let jadwal: ReturnType<typeof setTimeout> | undefined;

function sambungUlang() {
  clearTimeout(jadwal);
  jadwal = setTimeout(() => {
    const topik = [...new Set([...pendengar].map((p) => p.topik))].sort();
    const kunci = topik.join("|");
    if (kunci === topikAktif && es) return;
    es?.close(); es = null; topikAktif = kunci;
    if (!topik.length) return;
    const sumber = new EventSource(`/api/siaran?${topik.map((t) => `topik=${encodeURIComponent(t)}`).join("&")}`);
    es = sumber;
    sumber.addEventListener("siap", () => pendengar.forEach((p) => p.status?.("SUBSCRIBED")));
    sumber.addEventListener("ubah", (e) => {
      const t = JSON.parse((e as MessageEvent).data) as string;
      pendengar.forEach((p) => { if (p.topik === t) p.ubah(); });
    });
    sumber.onerror = () => pendengar.forEach((p) => p.status?.("CHANNEL_ERROR"));
  }, 30);
}

function kanal(topik: string) {
  const p: Pendengar = { topik, ubah: () => {} };
  const ch = {
    on(_jenis: string, _f: unknown, cb: () => void) { p.ubah = cb; return ch; },
    subscribe(status?: (s: string) => void) { p.status = status; pendengar.add(p); sambungUlang(); return ch; },
    unsubscribe() { pendengar.delete(p); sambungUlang(); return Promise.resolve("ok"); },
  };
  return ch;
}

const klienMysqlBrowser = {
  async rpc(nama: string, argumen: Record<string, unknown> = {}) {
    try {
      const r = await fetch(`/api/rpc/${nama}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(argumen), cache: "no-store" });
      const j = (await r.json()) as { data: unknown; error: unknown };
      return { data: j.data, error: j.error ?? null };
    } catch (e) {
      return { data: null, error: { message: (e as Error).message || "Koneksi terputus", code: "" } };
    }
  },
  auth: {
    async signOut() { await fetch("/api/auth/keluar", { method: "POST" }).catch(() => {}); return { error: null }; },
  },
  storage: {
    from(bucket: string) {
      const jalur = (n: string) => `${encodeURIComponent(bucket)}/${n.split("/").map(encodeURIComponent).join("/")}`;
      return {
        async upload(nama: string, isi: Blob, o: { contentType?: string; upsert?: boolean } = {}) {
          try {
            const r = await fetch(`/api/berkas/unggah/${jalur(nama)}`, { method: "POST", body: isi, headers: { "content-type": o.contentType || isi.type || "application/octet-stream", "x-upsert": String(!!o.upsert) } });
            const j = (await r.json()) as { data: unknown; error: { message: string } | null };
            return { data: j.data, error: j.error };
          } catch (e) { return { data: null, error: { message: (e as Error).message } }; }
        },
        getPublicUrl(nama: string) { return { data: { publicUrl: `/api/berkas/publik/${jalur(nama)}` } }; },
      };
    },
  },
  channel: (topik: string) => kanal(topik),
  removeChannel: (ch: { unsubscribe(): Promise<string> }) => ch.unsubscribe(),
};

// Klien Supabase di browser (memakai sesi login yang sama), untuk unggah file besar langsung ke Storage
export const supabaseBrowser = (): Klien =>
  process.env.NEXT_PUBLIC_MATOER_DB === "mysql"
    ? (klienMysqlBrowser as unknown as Klien)
    : buatBrowser();
