"use client";

import { useActionState, useState } from "react";
import { chooseFormation, saveBiodata } from "@/app/dashboard/sscasn/actions";
import { Field, FormMessage, Input, Select } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import type { FormState } from "@/lib/form";
import { EDUCATION_NAME } from "@/lib/labels";
import type { Biodata } from "@/lib/sscasn/schemas";
import { FormationSelect, type FormationChoice } from "./formation-select";

export function FormationStep({ id, current, formations }: { id: string; current: string; formations: FormationChoice[] }) {
  const [formation, setFormation] = useState(current);
  const [state, action] = useActionState<FormState, FormData>(chooseFormation.bind(null, id), {});
  return (
    <form action={action} className="max-w-2xl space-y-5">
      <Field id="formationId" label="Formasi yang dilamar" hint="Satu pelamar hanya boleh memilih satu formasi dalam satu tahun anggaran." error={state.fields?.formationId}>{(p) => <FormationSelect formations={formations} value={formation} onChange={setFormation} {...p} />}</Field>
      <FormMessage>{state.error}</FormMessage>
      <SubmitButton pendingText="Menyimpan">Simpan dan lanjut</SubmitButton>
    </form>
  );
}

export function BiodataStep({ id, biodata }: { id: string; biodata: Partial<Biodata> }) {
  const [values, setValues] = useState({ fullName: "", birthPlace: "", birthDate: "", educationLevel: "", majorName: "", university: "", ...biodata });
  const [state, action] = useActionState<FormState, FormData>(saveBiodata.bind(null, id), {});
  const bind = (name: keyof typeof values) => ({ value: values[name], onChange: (e: { target: { value: string } }) => setValues({ ...values, [name]: e.target.value }) });
  return (
    <form action={action} className="max-w-2xl space-y-5" noValidate>
      <Field id="fullName" label="Nama lengkap" hint="Persis seperti di KTP, tanpa gelar." error={state.fields?.fullName}>{(p) => <Input autoComplete="name" {...bind("fullName")} {...p} />}</Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="birthPlace" label="Tempat lahir" error={state.fields?.birthPlace}>{(p) => <Input {...bind("birthPlace")} {...p} />}</Field>
        <Field id="birthDate" label="Tanggal lahir" error={state.fields?.birthDate}>{(p) => <Input type="date" autoComplete="bday" min="1950-01-01" max="2012-12-31" {...bind("birthDate")} {...p} />}</Field>
      </div>
      <div className="grid gap-5 sm:grid-cols-[2fr_3fr]">
        <Field id="educationLevel" label="Jenjang" error={state.fields?.educationLevel}>{(p) => (
          <Select {...bind("educationLevel")} {...p}><option value="" disabled>Pilih jenjang</option>{Object.entries(EDUCATION_NAME).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</Select>
        )}</Field>
        <Field id="majorName" label="Jurusan" hint="Persis seperti di ijazah." error={state.fields?.majorName}>{(p) => <Input {...bind("majorName")} {...p} />}</Field>
      </div>
      <Field id="university" label="Perguruan tinggi atau sekolah" error={state.fields?.university}>{(p) => <Input autoComplete="organization" {...bind("university")} {...p} />}</Field>
      <p className="text-sm text-muted">SSCASN yang asli juga meminta NIK dan nomor Kartu Keluarga. Di sini tidak diminta, dan jangan dituliskan.</p>
      <FormMessage>{state.error}</FormMessage>
      <SubmitButton pendingText="Menyimpan">Simpan dan lanjut</SubmitButton>
    </form>
  );
}
