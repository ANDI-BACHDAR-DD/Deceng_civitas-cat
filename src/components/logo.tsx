import Link from "next/link";

/** Four bubbles of an answer sheet, one filled in. */
export const Logo = ({ href = "/" }: { href?: string }) => (
  <Link href={href} className="inline-flex items-center gap-2.5 text-xl font-bold tracking-tight">
    <svg viewBox="0 0 28 28" className="size-7" aria-hidden>
      <g fill="none" stroke="var(--color-print)" strokeWidth="2"><circle cx="7" cy="7" r="5" /><circle cx="21" cy="7" r="5" /><circle cx="7" cy="21" r="5" /></g>
      <circle cx="21" cy="21" r="6" fill="var(--color-pencil)" />
    </svg>
    CivitasCAT
  </Link>
);
