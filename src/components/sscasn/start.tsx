"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { start } from "@/app/dashboard/sscasn/actions";
import { Button } from "@/components/ui/button";
import { Field, FormMessage } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormState } from "@/lib/form";
import { FormationSelect, type FormationChoice } from "./formation-select";

/** Two ways in: the examples, which anyone may try, and one's own documents. */
export function StartForms({ formations, initial, isDemo, ai, used }: { formations: FormationChoice[]; initial: string; isDemo: boolean; ai: boolean; /** The one free simulation with own documents is gone. */ used: boolean }) {
  const [formation, setFormation] = useState(initial);
  const [samples, startSamples] = useActionState<FormState, FormData>(start, {});
  const [own, startOwn] = useActionState<FormState, FormData>(start, {});
  return (
    <div className="grid gap-x-14 gap-y-10 lg:grid-cols-2">
      <section>
        <h2 className="text-2xl font-bold tracking-tight">Coba dengan berkas contoh</h2>
        <p className="mt-2 text-muted">Berkas milik pelamar fiktif, Andi Pratama. {ai ? "AI membacanya, lalu kamu melihat hasilnya dalam beberapa detik." : "Buka setiap berkas dan temukan sendiri kesalahannya."}</p>
        <div className="mt-5 flex flex-wrap gap-3">
          <form action={startSamples}><input type="hidden" name="samples" value="flawed" /><SubmitButton pendingText="Menyiapkan">Berkas bermasalah</SubmitButton></form>
          <form action={startSamples}><input type="hidden" name="samples" value="good" /><SubmitButton pendingText="Menyiapkan" variant="outline">Berkas lengkap</SubmitButton></form>
        </div>
        <div className="mt-4"><FormMessage>{samples.error}</FormMessage></div>
      </section>
      <section>
        <h2 className="text-2xl font-bold tracking-tight">Pakai dokumenmu sendiri</h2>
        {isDemo ? <p className="mt-2 text-muted">Akun demo dipakai bersama, jadi tidak bisa menyimpan dokumen. Buat akun gratis untuk memeriksa dokumenmu sendiri.</p> : used ? (
          <><p className="mt-2 mb-4 text-muted">Simulasi gratismu dengan dokumen sendiri sudah dipakai. Dengan VIP kamu bisa memulai lagi sepuasnya, misalnya untuk formasi lain.</p><Button asChild><Link href="/dashboard/vip">Lihat VIP</Link></Button></>
        ) : (
          <form action={startOwn} className="mt-4 space-y-4">
            <Field id="formationId" label="Formasi yang dilamar" error={own.fields?.formationId}>{(p) => <FormationSelect formations={formations} value={formation} onChange={setFormation} {...p} />}</Field>
            <FormMessage>{own.error}</FormMessage>
            <SubmitButton pendingText="Memulai">Mulai simulasi</SubmitButton>
          </form>
        )}
      </section>
    </div>
  );
}
