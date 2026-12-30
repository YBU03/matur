// Cast teks jsonb (p->>'x') ke tipe PostgreSQL dengan pesan galat yang sama persis.
import { GalatRpc } from "./dasar";

/** p->>'x': string apa adanya, nilai lain menjadi teks JSON, null tetap null. */
export const teks = (v: unknown) => (v == null ? null : typeof v === "string" ? v : JSON.stringify(v));
const salah = (tipe: string, s: string) => new GalatRpc(`invalid input syntax for type ${tipe}: "${s}"`);
export function uuidPg(v: unknown) {
  const s = teks(v); if (s == null) return null;
  if (!/^\s*\{?[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\}?\s*$/i.test(s)) throw salah("uuid", s);
  const h = s.replace(/[^0-9a-f]/gi, "").toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
export function bigintPg(v: unknown) { const s = teks(v); if (s == null) return null; if (!/^\s*[+-]?\d+\s*$/.test(s)) throw salah("bigint", s); return Number(s); }
export function intPg(v: unknown) {
  const s = teks(v); if (s == null) return null; if (!/^\s*[+-]?\d+\s*$/.test(s)) throw salah("integer", s);
  const n = Number(s); if (n > 2147483647 || n < -2147483648) throw new GalatRpc(`value "${s.trim()}" is out of range for type integer`); return n;
}
export function numericPg(v: unknown) {
  const s = teks(v); if (s == null) return null;
  if (!/^\s*[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?\s*$/i.test(s)) throw salah("numeric", s); return Number(s);
}
export function boolPg(v: unknown) {
  const s = teks(v); if (s == null) return null; const b = s.trim().toLowerCase();
  if (["t", "tr", "tru", "true", "y", "ye", "yes", "on", "1"].includes(b)) return true;
  if (["f", "fa", "fal", "fals", "false", "n", "no", "of", "off", "0"].includes(b)) return false;
  throw salah("boolean", s);
}
export function tanggalPg(v: unknown) { const s = teks(v); if (s == null) return null; if (!/^\s*\d{4}-\d{2}-\d{2}\s*$/.test(s)) throw salah("date", s); return s.trim(); }

/** a || b untuk jsonb (array/objek/skalar). */
export function gabungJsonb(a: unknown, b: unknown): unknown {
  const arr = (x: unknown) => (Array.isArray(x) ? x : [x]);
  const obj = (x: unknown) => x != null && typeof x === "object" && !Array.isArray(x);
  if (obj(a) && obj(b)) return { ...(a as object), ...(b as object) };
  return [...arr(a), ...arr(b)];
}
/** jsonb_array_elements(x) dengan galat PostgreSQL untuk non-array. */
export function elemen(x: unknown): unknown[] {
  if (Array.isArray(x)) return x;
  throw new GalatRpc(x != null && typeof x === "object" ? "cannot extract elements from an object" : "cannot extract elements from a scalar");
}
export const jenisJsonb = (x: unknown) => (x === null ? "null" : Array.isArray(x) ? "array" : typeof x === "object" ? "object" : typeof x === "string" ? "string" : typeof x === "number" ? "number" : "boolean");
