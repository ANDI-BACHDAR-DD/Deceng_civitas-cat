"use client";

import { useActionState, useState } from "react";
import { saveProfile } from "@/app/dashboard/profile/actions";
import type { formations, profiles } from "@/lib/db/schema";
import { eligibility } from "@/lib/exam/eligibility";
import type { FormState } from "@/lib/form";
import { EDUCATION_NAME, PROVINCES, type EducationLevel } from "@/lib/labels";
import { Field, FormMessage, Input, Select } from "./ui/field";
import { SubmitButton } from "./ui/submit-button";

type Formation = typeof formations.$inferSelect;
const Empty = ({ children }: { children: string }) => <option value="" disabled>{children}</option>;

export function ProfileForm({ profile, formations: list }: { profile: typeof profiles.$inferSelect; formations: Formation[] }) {
  // Controlled, because React clears a form after its action.
  const [values, setValues] = useState({
    fullName: profile.fullName, educationLevel: profile.educationLevel ?? "", majorName: profile.majorName ?? "", targetProvince: profile.targetProvince ?? "", targetFormationId: profile.targetFormationId ?? "",
  });
  const [state, action] = useActionState<FormState, FormData>(saveProfile, {});
  const bind = (name: keyof typeof values) => ({ value: values[name], onChange: (e: { target: { value: string } }) => setValues({ ...values, [name]: e.target.value }) });
  const level = (values.educationLevel || null) as EducationLevel | null;
  const chosen = list.find((f) => f.id === values.targetFormationId);
  const fit = chosen && eligibility(chosen, level, values.majorName);
  const majors = [...new Set(list.flatMap((f) => f.requiredMajors))].sort();
  return (
    <form action={action} className="space-y-5" noValidate>
      <Field id="fullName" label="Nama lengkap" error={state.fields?.fullName}>{(p) => <Input autoComplete="name" {...bind("fullName")} {...p} />}</Field>
      <div className="grid gap-5 sm:grid-cols-[2fr_3fr]">
        <Field id="educationLevel" label="Jenjang" error={state.fields?.educationLevel}>{(p) => (
          <Select {...bind("educationLevel")} {...p}><Empty>Pilih jenjang</Empty>{Object.entries(EDUCATION_NAME).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</Select>
        )}</Field>
        <Field id="majorName" label="Jurusan" error={state.fields?.majorName}>{(p) => <><Input list="majors" autoComplete="off" {...bind("majorName")} {...p} /><datalist id="majors">{majors.map((m) => <option key={m} value={m} />)}</datalist></>}</Field>
      </div>
      <Field id="targetProvince" label="Provinsi tujuan" error={state.fields?.targetProvince}>{(p) => (
        <Select {...bind("targetProvince")} {...p}><Empty>Pilih provinsi</Empty>{PROVINCES.map((name) => <option key={name}>{name}</option>)}</Select>
      )}</Field>
      <Field id="targetFormationId" label="Formasi incaran" hint="Kuota dan jumlah pelamarnya simulasi." error={state.fields?.targetFormationId}>{(p) => (
        <Select {...bind("targetFormationId")} {...p}><Empty>Pilih formasi</Empty>
          {[...Map.groupBy(list, (f) => f.positionTitle)].map(([position, group]) => (
            <optgroup key={position} label={position}>{group.map((f) => <option key={f.id} value={f.id}>{f.agencyName}, {f.placementRegion} (kuota {f.quotaCount})</option>)}</optgroup>
          ))}
        </Select>
      )}</Field>
      {chosen && fit !== "unknown" && (
        <FormMessage tone={fit === "fits" ? "success" : "error"}>
          {fit === "fits" ? "Jenjang dan jurusanmu sesuai dengan syarat formasi ini."
            : fit === "level" ? `Formasi ini meminta ${chosen.educationLevels.map((l) => EDUCATION_NAME[l]).join(" atau ")}. Pada pendaftaran sungguhan, kamu tidak memenuhi syarat.`
            : `Jurusanmu tidak ada dalam syarat formasi ini: ${chosen.requiredMajors.join(", ")}. Pada pendaftaran sungguhan, kamu tidak memenuhi syarat.`}
        </FormMessage>
      )}
      {state.success && <FormMessage tone="success">{state.success}</FormMessage>}
      <SubmitButton pendingText="Menyimpan">Simpan profil</SubmitButton>
    </form>
  );
}
