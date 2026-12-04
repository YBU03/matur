"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type MouseEvent } from "react";

export function PeriksaInternalLink({ href }: { href: string }) {
  const pathname = usePathname();
  const [pending, setPending] = useState(false);

  useEffect(() => {
    setPending(false);
  }, [pathname]);

  useEffect(() => {
    if (!pending) return;
    // Lepaskan tombol bila navigasi gagal/terputus agar pengguna tetap bisa mencoba lagi.
    const timeout = window.setTimeout(() => setPending(false), 60_000);
    return () => window.clearTimeout(timeout);
  }, [pending]);

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (pending) {
      event.preventDefault();
      return;
    }
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    setPending(true);
  };

  return (
    <Link
      href={href}
      onClick={handleClick}
      aria-disabled={pending}
      aria-busy={pending}
      className={`inline-flex min-w-36 items-center justify-center gap-2 rounded-lg bg-matur-700 px-3 py-2 text-sm font-semibold text-white transition-opacity ${pending ? "cursor-wait opacity-80" : "hover:bg-matur-800"}`}
    >
      {pending ? (
        <>
          <span
            aria-hidden="true"
            className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
          />
          <span role="status">Memuat…</span>
        </>
      ) : (
        "Periksa Internal →"
      )}
    </Link>
  );
}
