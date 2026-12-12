// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { PosAntrean } from "@/components/pos-antrean";
import { Queue, type Order } from "@/app/kasir/(terminal)/antrean/queue";
const api = vi.hoisted(() => ({
  rows: [] as { checkout: { client_id: string; izin_id: string } }[],
  active: false,
  report: vi.fn(),
  send: vi.fn(),
  load: vi.fn(),
  status: vi.fn(),
  event: null as null | (() => void),
  subscribed: null as null | ((s: string) => void),
  remove: vi.fn(),
  filter: null as unknown,
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/lib/pos-tim-actions", () => ({ laporPerangkatPos: api.report }));
vi.mock("@/lib/pos-actions", () => ({ ubahStatus: api.status }));
vi.mock("@/lib/antrean-barista-actions", () => ({
  muatAntreanBarista: api.load,
}));
vi.mock("@/lib/supabase/browser", () => ({
  supabaseBrowser: () => ({
    channel: (topic: string, opts: unknown) => {
      const ch = {
        on: (type: string, filter: object, cb: () => void) => {
          api.filter = { type, topic, opts, ...filter };
          api.event = cb;
          return ch;
        },
        subscribe: (cb: (s: string) => void) => {
          api.subscribed = cb;
          return ch;
        },
      };
      return ch;
    },
    removeChannel: api.remove,
  }),
}));
vi.mock("@/lib/pos-offline", () => ({
  checkoutSedangDikirim: () => api.active,
  bacaAntrean: async () => [...api.rows],
  migrasiAntreanLama: async () => {},
  tandaiPindahBeku: async () => {},
  kirimCheckout: api.send,
  hapusTertunda: async (id: string) => {
    api.rows = api.rows.filter((x) => x.checkout.client_id !== id);
    window.dispatchEvent(new Event("matoer-antrean"));
  },
  simpanTertunda: async () => {
    window.dispatchEvent(new Event("matoer-antrean"));
  },
}));
let root: Root, host: HTMLDivElement;
const order: Order = {
  id: "one",
  nomor: 1,
  kanal: "langsung",
  tipe: "take_away",
  pelanggan: "Pelanggan Uji",
  meja: null,
  status_pesanan: "baru",
  created_at: new Date().toISOString(),
  item_transaksi: [{ nama: "Kopi Uji", qty: 1, catatan: null }],
};
beforeEach(() => {
  (
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  vi.clearAllMocks();
  api.rows = [];
  api.active = false;
  api.event = null;
  api.subscribed = null;
  api.report.mockResolvedValue({});
  api.send.mockResolvedValue({ receipt: { id: "saved" } });
  api.load.mockResolvedValue({ orders: [] });
  api.status.mockResolvedValue({});
  Object.defineProperty(navigator, "onLine", {
    value: true,
    configurable: true,
  });
  Object.defineProperty(document, "visibilityState", {
    value: "visible",
    configurable: true,
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
});
const mount = async (el: ReturnType<typeof createElement>) =>
  act(async () => root.render(el));
const advance = async (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
it("idle POS reports once, skips repeated idle ticks, and keeps a one-minute heartbeat", async () => {
  await mount(createElement(PosAntrean));
  expect(api.report).toHaveBeenCalledTimes(1);
  await advance(59_000);
  expect(api.report).toHaveBeenCalledTimes(1);
  expect(api.send).not.toHaveBeenCalled();
  await advance(1_000);
  expect(api.report).toHaveBeenCalledTimes(2);
});
it("new durable queue event sends promptly and removes only confirmed receipt", async () => {
  await mount(createElement(PosAntrean));
  api.rows = [{ checkout: { client_id: "sale1", izin_id: "permit" } }];
  await act(async () => {
    window.dispatchEvent(new Event("matoer-antrean"));
  });
  await advance(300);
  expect(api.send).toHaveBeenCalledTimes(1);
  expect(api.send.mock.calls[0][0]).toMatchObject({
    client_id: "sale1",
    sinkron_offline: true,
  });
  expect(api.rows).toEqual([]);
});
it("failed sale stays queued without a retry loop, then retries on restored connection", async () => {
  api.rows = [{ checkout: { client_id: "sale1", izin_id: "permit" } }];
  api.send.mockResolvedValueOnce({ error: "Belum diterima" });
  await mount(createElement(PosAntrean));
  await advance(1_000);
  expect(api.send).toHaveBeenCalledTimes(1);
  expect(api.rows).toHaveLength(1);
  await act(async () => {
    window.dispatchEvent(new Event("online"));
  });
  expect(api.send).toHaveBeenCalledTimes(2);
  expect(api.rows).toHaveLength(0);
});
it("device report failure never prevents sales delivery, and offline waits for reconnect", async () => {
  api.report.mockRejectedValue(new Error("telemetry failed"));
  api.rows = [{ checkout: { client_id: "sale1", izin_id: "permit" } }];
  Object.defineProperty(navigator, "onLine", {
    value: false,
    configurable: true,
  });
  await mount(createElement(PosAntrean));
  expect(api.send).not.toHaveBeenCalled();
  Object.defineProperty(navigator, "onLine", {
    value: true,
    configurable: true,
  });
  await act(async () => {
    window.dispatchEvent(new Event("online"));
  });
  expect(api.send).toHaveBeenCalledTimes(1);
  expect(api.rows).toHaveLength(0);
});
it("barista scopes realtime by outlet and coalesces a burst without route refresh", async () => {
  await mount(createElement(Queue, { orders: [], outletId: "outlet1" }));
  expect(api.filter).toMatchObject({
    type: "broadcast",
    event: "ubah",
    topic: "t:sinyal_antrean_pos:outlet:outlet1",
    opts: { config: { private: true } },
  });
  api.load.mockResolvedValue({ orders: [order] });
  await act(async () => {
    api.subscribed!("SUBSCRIBED");
  });
  expect(host.textContent).toContain("Pelanggan Uji");
  api.load.mockClear();
  await act(async () => {
    api.event!();
    api.event!();
    api.event!();
  });
  await advance(400);
  expect(api.load).toHaveBeenCalledTimes(1);
  await advance(60_000);
  expect(api.load).toHaveBeenCalledTimes(1);
});
it("barista pauses reads while hidden, reconciles on resume, and polls on disconnected realtime", async () => {
  await mount(createElement(Queue, { orders: [order], outletId: "outlet1" }));
  Object.defineProperty(document, "visibilityState", {
    value: "hidden",
    configurable: true,
  });
  await advance(90_000);
  expect(api.load).not.toHaveBeenCalled();
  Object.defineProperty(document, "visibilityState", {
    value: "visible",
    configurable: true,
  });
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(api.load).toHaveBeenCalledTimes(1);
  await advance(30_000);
  expect(api.load).toHaveBeenCalledTimes(2);
});
it("failed barista read preserves previous orders and reports the failure", async () => {
  api.load.mockResolvedValue({ error: "Antrean belum dapat diperbarui" });
  await mount(createElement(Queue, { orders: [order], outletId: "outlet1" }));
  await act(async () => {
    api.subscribed!("SUBSCRIBED");
  });
  expect(host.textContent).toContain("Pelanggan Uji");
  expect(host.textContent).toContain("Antrean belum dapat diperbarui");
});
it("overlapping reconnect/manual events never send a queued sale concurrently", async () => {
  let finish!: (v: { receipt: { id: string } }) => void;
  api.rows = [{ checkout: { client_id: "sale1", izin_id: "permit" } }];
  api.send.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await mount(createElement(PosAntrean));
  await act(async () => {
    window.dispatchEvent(new Event("online"));
    window.dispatchEvent(new Event("pos-sync"));
  });
  expect(api.send).toHaveBeenCalledTimes(1);
  await act(async () => {
    finish({ receipt: { id: "saved" } });
  });
  expect(api.rows).toHaveLength(0);
});
it("successful realtime reconciliation does not replace the document or reset scroll", async () => {
  await mount(createElement(Queue, { orders: [order], outletId: "outlet1" }));
  const card = host.querySelector("article");
  host.scrollTop = 450;
  api.load.mockResolvedValue({
    orders: [
      {
        ...order,
        item_transaksi: [{ nama: "Kopi Revisi", qty: 2, catatan: null }],
      },
    ],
  });
  await act(async () => {
    api.subscribed!("SUBSCRIBED");
  });
  expect(host.querySelector("article")).toBe(card);
  expect(host.scrollTop).toBe(450);
  expect(host.textContent).toContain("Kopi Revisi");
});

it("background skips a live payment, then retries the durable sale once it is no longer in flight", async () => {
  api.active = true;
  api.rows = [{ checkout: { client_id: "live", izin_id: "permit" } }];
  await mount(createElement(PosAntrean));
  expect(api.send).not.toHaveBeenCalled();
  api.active = false;
  await advance(30_000);
  expect(api.send).toHaveBeenCalledTimes(1);
});

it("device freshness heartbeat continues when a tab is hidden, without sending an empty checkout", async () => {
  await mount(createElement(PosAntrean));
  Object.defineProperty(document, "visibilityState", {
    value: "hidden",
    configurable: true,
  });
  await advance(60_000);
  expect(api.report).toHaveBeenCalledTimes(2);
  expect(api.send).not.toHaveBeenCalled();
});

it("connection notice recovers on online event even before the websocket emits a new status", async () => {
  await mount(createElement(Queue, { orders: [order], outletId: "outlet1" }));
  await act(async () => {
    api.subscribed!("SUBSCRIBED");
  });
  Object.defineProperty(navigator, "onLine", {
    value: false,
    configurable: true,
  });
  await act(async () => {
    window.dispatchEvent(new Event("offline"));
  });
  expect(host.textContent).toContain("Offline ·");
  Object.defineProperty(navigator, "onLine", {
    value: true,
    configurable: true,
  });
  await act(async () => {
    window.dispatchEvent(new Event("online"));
  });
  expect(host.textContent).not.toContain("Offline ·");
  expect(host.textContent).toContain("Pembaruan pesanan terhubung");
});
