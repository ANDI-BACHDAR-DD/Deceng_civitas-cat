"use client";

import { LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";

export function StartButton({ packageId, minutes }: { packageId: string; minutes: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/exams/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ packageId }) });
      const reply = (await response.json()) as { attemptId?: string; error?: { message: string } };
      // Stays busy: the exam room is loading.
      if (reply.attemptId) return router.push(`/exam/${reply.attemptId}`);
      setError(reply.error?.message ?? "Ujian belum bisa dimulai. Coba lagi.");
    } catch {
      setError("Server tidak bisa dihubungi. Periksa koneksimu, lalu coba lagi.");
    }
    setBusy(false);
  }

  return (
    <div className="space-y-4">
      <Button size="lg" onClick={start} disabled={busy}>{busy ? <><LoaderCircle className="animate-spin" aria-hidden />Menyiapkan soal</> : `Mulai ujian ${minutes} menit`}</Button>
      <FormMessage>{error}</FormMessage>
    </div>
  );
}
