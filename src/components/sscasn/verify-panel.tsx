"use client";

import { CircleCheck, CircleX, Info, LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FormMessage } from "@/components/ui/field";
import { DOCUMENTS, KINDS, type Documents } from "@/lib/sscasn/documents";
import { SELF_CHECKS, type Finding, type SelfCheckId, type SelfChecks, type Verdict } from "@/lib/sscasn/judge";
import { cn } from "@/lib/utils";

const CHECKS = Object.entries(SELF_CHECKS) as [SelfCheckId, (typeof SELF_CHECKS)[SelfCheckId]][];

/** Reads with the AI where that is allowed, and with the applicant's own eyes everywhere else. */
export function VerifyPanel({ id, documents, ready, ai, personal, checked }: { id: string; documents: Documents; ready: boolean; ai: boolean; personal: boolean; checked: boolean }) {
  const router = useRouter();
  const [consent, setConsent] = useState(false);
  const [ticked, setTicked] = useState<SelfChecks>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const present = KINDS.filter((kind) => documents[kind]);

  const run = async (body: object) => {
    setBusy(true);
    setError(undefined);
    try {
      const response = await fetch("/api/ai/verify-documents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ simulationId: id, ...body }) });
      const answer = (await response.json()) as { ok: boolean; error?: { message: string } };
      if (!answer.ok) setError(answer.error?.message ?? "Pemeriksaan gagal. Coba lagi.");
      else router.refresh();
    } catch {
      setError("Sambungan terputus. Coba lagi.");
    }
    setBusy(false);
  };
  // What is left unticked has been looked at and is not right.
  const self = () => run({ mode: "self", checks: Object.fromEntries(CHECKS.filter(([, c]) => documents[c.kind]).map(([key]) => [key, ticked[key] === true])) });

  if (!ready) return <p className="text-lg">Lengkapi biodata dulu, lalu kembali ke sini.</p>;
  const label = (text: string, waiting: string) => (busy ? <><LoaderCircle className="animate-spin" aria-hidden />{waiting}</> : text);
  return (
    <div className="space-y-5">
      {ai ? (
        <>
          {personal && <Checkbox checked={consent} onChange={(e) => setConsent(e.target.checked)}>Saya setuju dokumen saya dikirim ke Google Gemini untuk dibaca. CivitasCAT tidak memakainya untuk hal lain.</Checkbox>}
          <Button size="lg" variant={checked ? "outline" : "default"} disabled={busy || (personal && !consent)} onClick={() => run({ mode: "ai", consent })}>{label(checked ? "Periksa lagi dengan AI" : "Periksa dengan AI", "Membaca dokumen")}</Button>
          <p className="max-w-2xl text-sm text-muted">AI hanya membaca isi dokumen. Keputusan MS atau TMS dihitung dari aturan yang sama untuk semua orang.</p>
        </>
      ) : (
        <>
          {!!present.length && (
            <div className="max-w-2xl">
              <h3 className="text-lg font-semibold">Periksa sendiri</h3>
              <p className="mt-1 text-muted">{personal ? "Dokumen pribadimu tidak dikirim ke AI. Buka setiap dokumen, lalu centang yang sudah benar." : "Buka setiap dokumen, lalu centang yang sudah benar."}</p>
              {present.map((kind) => (
                <fieldset key={kind} className="mt-5 space-y-3">
                  <legend className="mb-3 flex w-full items-baseline gap-3 font-semibold">{DOCUMENTS[kind].name}<a href={`/api/sscasn/${id}/${kind}`} target="_blank" rel="noreferrer" className="text-sm font-medium underline underline-offset-4">Buka dokumen</a></legend>
                  {CHECKS.filter(([, c]) => c.kind === kind).map(([key, c]) => <Checkbox key={key} checked={ticked[key] === true} onChange={(e) => setTicked({ ...ticked, [key]: e.target.checked })}>{c.text}</Checkbox>)}
                </fieldset>
              ))}
            </div>
          )}
          <Button size="lg" variant={checked ? "outline" : "default"} disabled={busy} onClick={self}>{label("Lihat hasil", "Menghitung")}</Button>
        </>
      )}
      <FormMessage>{error}</FormMessage>
    </div>
  );
}

const VERDICTS = {
  MS: { title: "Memenuhi Syarat", text: "Semua yang diperiksa sudah benar. Di pendaftaran sungguhan, panitia instansi yang memutuskan.", style: "border-ok bg-ok-soft" },
  TMS: { title: "Tidak Memenuhi Syarat", text: "Perbaiki yang ditandai di bawah, lalu periksa lagi. Di SSCASN, berkas tidak bisa diganti setelah pendaftaran diakhiri.", style: "border-danger bg-danger-soft" },
} as const;

const LOOK = { fail: { icon: CircleX, color: "text-danger", name: "Perlu diperbaiki" }, unknown: { icon: Info, color: "text-muted", name: "Belum diperiksa" }, tip: { icon: Info, color: "text-print", name: "Saran" }, ok: { icon: CircleCheck, color: "text-ok", name: "Sudah benar" } };

export function Result({ verdict, findings, checkedBy }: { verdict: Verdict; findings: Finding[]; checkedBy: "AI" | "SELF" }) {
  const order = ["fail", "unknown", "tip", "ok"] as const;
  return (
    <section aria-labelledby="verdict">
      {verdict && (
        <div className={cn("rounded-lg border-2 p-5 sm:p-6", VERDICTS[verdict].style)}>
          <h2 id="verdict" className="text-3xl font-bold tracking-tight">{verdict}: {VERDICTS[verdict].title}</h2>
          <p className="mt-2 max-w-2xl text-lg">{VERDICTS[verdict].text}</p>
          <p className="mt-2 text-sm">Hasil simulasi, {checkedBy === "AI" ? "dibaca oleh AI" : "diperiksa sendiri"}.</p>
        </div>
      )}
      {order.map((status) => {
        const list = findings.filter((f) => f.status === status);
        const { icon: Icon, color, name } = LOOK[status];
        return !!list.length && (
          <div key={status} className="mt-8">
            <h3 className="text-xl font-bold">{name}</h3>
            <ul className="mt-3 divide-y border-y">
              {list.map((f) => (
                <li key={f.id} className="flex gap-3 py-3.5">
                  <Icon className={cn("mt-0.5 size-5 shrink-0", color)} aria-hidden />
                  <div className="min-w-0"><p><span className="font-semibold">{f.title}.</span> {f.detail}</p>{f.fix && <p className="mt-1 text-muted">{f.fix}</p>}</div>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
