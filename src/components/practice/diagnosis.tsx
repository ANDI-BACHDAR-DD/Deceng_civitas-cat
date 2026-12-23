"use client";

import { LoaderCircle } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import { post } from "@/lib/post";
import type { Diagnosis } from "@/lib/practice/diagnosis-schema";

export function DiagnosisPanel({ attemptId, saved }: { attemptId: string; saved: Diagnosis | null }) {
  const [diagnosis, setDiagnosis] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function ask() {
    setBusy(true);
    setError(undefined);
    const { data, error } = await post<{ diagnosis: Diagnosis }>("/api/ai/diagnose", { attemptId }, 60_000);
    if (data) setDiagnosis(data.diagnosis);
    else setError(error);
    setBusy(false);
  }

  return (
    <section aria-live="polite" aria-busy={busy}>
      <h2 className="text-2xl font-bold tracking-tight">Diagnosis AI</h2>
      {diagnosis ? (
        <div className="mt-3 max-w-3xl">
          <p className="text-lg leading-relaxed">{diagnosis.summary}</p>
          <h3 className="mt-6 font-semibold">Yang perlu dilatih lebih dulu</h3>
          <ul className="mt-2 divide-y border-y">
            {diagnosis.priorities.map((p) => <li key={p.topic} className="py-3.5"><p className="font-semibold">{p.topic}</p><p className="mt-0.5">{p.problem}</p><p className="mt-1.5 text-muted">{p.practice}</p></li>)}
          </ul>
          <h3 className="mt-6 font-semibold">Cara mengerjakan</h3>
          <p className="mt-1">{diagnosis.habit}</p>
          <p className="mt-4 text-sm text-muted">Ditulis AI dari nilai per topik dan waktumu, tanpa melihat jawabanmu satu per satu.</p>
        </div>
      ) : (
        <div className="mt-2 max-w-2xl space-y-4">
          <p className="text-muted">AI membaca nilai per topik dan waktumu, lalu menyarankan apa yang dilatih lebih dulu. Yang dikirim hanya angka per topik, tanpa nama atau email.</p>
          <Button onClick={ask} disabled={busy} variant="outline">{busy ? <><LoaderCircle className="animate-spin" aria-hidden />Membaca hasilmu</> : "Buat diagnosis"}</Button>
          <FormMessage>{error}</FormMessage>
        </div>
      )}
    </section>
  );
}
