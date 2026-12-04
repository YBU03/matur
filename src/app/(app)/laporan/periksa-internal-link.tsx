"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

export function PeriksaInternalLink({ href }: { href: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <Link
      href={href}
      prefetch={false}
      onNavigate={(event) => {
        event.preventDefault();
        if (!pending) startTransition(() => router.push(href));
      }}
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
