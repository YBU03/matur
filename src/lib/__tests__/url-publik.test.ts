import { NextRequest } from "next/server";
import { expect, it } from "vitest";
import { alihkan, asalSama } from "../url-publik";

const req = (h: Record<string, string>) =>
  new NextRequest("https://0.0.0.0:3000/api/pos/transaksi", { method: "POST", headers: h });

it("pengalihan memakai Location relatif, bukan alamat internal server", () => {
  const r = alihkan("/dashboard");
  expect(r.status).toBe(307);
  expect(r.headers.get("location")).toBe("/dashboard");
});

it("asal sama memakai host publik di balik proksi Hostinger", () => {
  expect(asalSama(req({ origin: "https://www.matoer.id", "x-forwarded-host": "www.matoer.id" }))).toBe(true);
  expect(asalSama(req({ origin: "https://matoer.id", host: "matoer.id" }))).toBe(true);
  expect(asalSama(req({ "sec-fetch-site": "same-origin" }))).toBe(true);
  expect(asalSama(req({ origin: "https://jahat.example", "x-forwarded-host": "www.matoer.id", "sec-fetch-site": "cross-site" }))).toBe(false);
  expect(asalSama(req({ "x-forwarded-host": "www.matoer.id" }))).toBe(false);
});
