"use client";

import { LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, Select } from "@/components/ui/field";
import type { Subtest } from "@/lib/bank/types";
import { post } from "@/lib/post";

export type DrillTopic = { subtest: Subtest; topic: string; share: number };

/** Five questions on one topic, written by the AI. The weakest topic comes first and is chosen already. */
export function DrillPanel({ topics, vip }: { topics: DrillTopic[]; vip: boolean }) {
  const router = useRouter();
  const [chosen, setChosen] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const topic = topics[chosen];
  if (!topic) return null;

  async function make() {
    setBusy(true);
    setError(undefined);
    const { data, error } = await post<{ slug: string }>("/api/ai/drill", { subtest: topic!.subtest, topic: topic!.topic }, 120_000);
    // Stays busy: the next page is loading.
    if (data) return router.push(`/dashboard/tryout/${data.slug}`);
    setError(error);
    setBusy(false);
  }

  return (
    <section id="latihan-ai" aria-busy={busy} className="scroll-mt-6 rounded-lg border-2 border-print bg-print-soft p-5 sm:p-6">
      <h2 className="text-2xl font-bold tracking-tight">Latihan AI</h2>
      {vip ? (
        <>
          <p className="mt-1 max-w-2xl">5 soal baru untuk satu topik. AI menulis soalnya, lalu mengerjakannya lagi tanpa melihat kunci. Soal yang jawabannya tidak cocok dibuang.</p>
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <div className="w-full max-w-xs"><Field id="drill-topic" label="Topik">{(p) => <Select {...p} value={chosen} disabled={busy} onChange={(e) => setChosen(Number(e.target.value))}>{topics.map((t, i) => <option key={`${t.subtest}${t.topic}`} value={i}>{t.topic} ({t.subtest}), {t.share}%</option>)}</Select>}</Field></div>
            <Button onClick={make} disabled={busy}>{busy ? <><LoaderCircle className="animate-spin" aria-hidden />Menyiapkan soal</> : "Buat 5 soal AI"}</Button>
          </div>
          <div aria-live="polite" className="mt-3">{busy && <p className="text-sm">Menulis dan memeriksa soal bisa memakan waktu sampai satu menit.</p>}<FormMessage>{error}</FormMessage></div>
        </>
      ) : (
        <>
          <p className="mt-1 max-w-2xl">Dapatkan 5 soal baru untuk {topic.topic}, topik yang paling banyak menghilangkan poinmu. Latihan AI termasuk dalam VIP.</p>
          <Button asChild className="mt-4"><Link href="/dashboard/vip">Lihat VIP</Link></Button>
        </>
      )}
    </section>
  );
}
