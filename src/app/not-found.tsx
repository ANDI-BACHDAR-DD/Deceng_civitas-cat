import Link from "next/link";
import { Logo } from "@/components/logo";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-8">
      <Logo />
      <h1 className="mt-20 text-4xl font-bold tracking-tight">Halaman ini tidak ada</h1>
      <p className="mt-3 text-lg text-muted">Tautannya mungkin sudah lama atau salah ketik.</p>
      <p className="mt-6"><Link href="/dashboard" className="font-medium underline underline-offset-4">Buka dasbor</Link></p>
    </main>
  );
}
