"use client";

import { LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { remove, upload } from "@/app/dashboard/sscasn/actions";
import { Button } from "@/components/ui/button";
import { DOCUMENTS, KINDS, type DocumentKind, type Documents } from "@/lib/sscasn/documents";
import { formatNumber } from "@/lib/utils";

export function DocumentsStep({ id, documents, isDemo }: { id: string; documents: Documents; isDemo: boolean }) {
  return (
    <div>
      <ul className="divide-y border-y">{KINDS.map((kind) => <DocumentRow key={kind} id={id} kind={kind} document={documents[kind]} isDemo={isDemo} />)}</ul>
      <p className="mt-4 max-w-2xl text-sm text-muted">Mulai CPNS 2026, ijazah dan pasfoto tidak diunggah saat mendaftar, dan surat pernyataan menyatu dengan surat lamaran. Instansi bisa meminta dokumen tambahan, jadi baca juga pengumumannya.</p>
      <Button asChild className="mt-6"><Link href="?langkah=meterai">Lanjut ke meterai</Link></Button>
    </div>
  );
}

function DocumentRow({ id, kind, document, isDemo }: { id: string; kind: DocumentKind; document: Documents[DocumentKind]; isDemo: boolean }) {
  const { name, format, accept, maxKb, hint } = DOCUMENTS[kind];
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const run = (work: () => Promise<{ error?: string }>) => startTransition(async () => {
    setError(undefined);
    // A lost connection rejects instead of answering.
    setError((await work().catch(() => ({ error: "Sambungan terputus. Coba lagi." }))).error);
  });
  const send = (file: File | undefined) => {
    if (!file) return;
    // Said here at once, because Vercel cuts off much larger requests before the server can explain.
    if (file.size > maxKb * 1024) return setError(`Berkas ini ${formatNumber(Math.ceil(file.size / 1024))} KB, batasnya ${maxKb} KB. Perkecil resolusi pindaiannya.`);
    const form = new FormData();
    form.set("file", file);
    run(() => upload(id, kind, form));
  };
  return (
    <li className="grid gap-x-8 gap-y-3 py-5 md:grid-cols-[1fr_auto] md:items-center">
      <div className="min-w-0">
        <h3 className="text-lg font-semibold">{name}</h3>
        <p className="text-muted">{hint} {format}, 80 sampai {formatNumber(maxKb)} KB.</p>
        {document && <p className="mt-1.5 truncate">{document.name}, {formatNumber(Math.ceil(document.size / 1024))} KB{document.sample && <span className="ml-2 rounded bg-print-soft px-1.5 py-0.5 text-sm font-semibold">Contoh</span>}</p>}
        <p role="alert" className="text-danger empty:hidden mt-1.5 font-medium">{error}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {pending && <LoaderCircle className="size-5 animate-spin text-print" aria-label="Sedang memproses" />}
        {document && <Button asChild variant="outline" size="sm"><a href={`/api/sscasn/${id}/${kind}`} target="_blank" rel="noreferrer">Lihat</a></Button>}
        {!isDemo && (
          <>
            {document && <Button variant="ghost" size="sm" disabled={pending} onClick={() => run(() => remove(id, kind))}>Hapus</Button>}
            <Button size="sm" variant={document ? "outline" : "default"} disabled={pending} onClick={() => input.current?.click()}>{document ? "Ganti" : "Unggah"}</Button>
            <input ref={input} type="file" accept={accept} aria-label={`Pilih berkas ${name}`} className="sr-only" tabIndex={-1} onChange={(e) => { send(e.target.files?.[0]); e.target.value = ""; }} />
          </>
        )}
      </div>
    </li>
  );
}
