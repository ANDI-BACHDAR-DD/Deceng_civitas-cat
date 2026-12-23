"use client";

import { Button } from "@/components/ui/button";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="mx-auto max-w-3xl px-5 py-24">
      <h1 className="text-4xl font-bold tracking-tight">Halaman ini gagal dimuat</h1>
      <p className="mt-3 text-lg text-muted">Datamu aman. Muat ulang halamannya. Kalau masih gagal, tunggu beberapa menit.</p>
      <Button className="mt-6" onClick={reset}>Muat ulang</Button>
    </main>
  );
}
