import type { Metadata } from "next";
import Link from "next/link";
import { DocumentsStep } from "@/components/sscasn/documents-step";
import { ForgetButton } from "@/components/sscasn/forget-button";
import { StampPractice } from "@/components/sscasn/stamp-practice";
import { StartForms } from "@/components/sscasn/start";
import { BiodataStep, FormationStep } from "@/components/sscasn/steps";
import { Result, VerifyPanel } from "@/components/sscasn/verify-panel";
import { requireMember } from "@/lib/auth";
import { asUser } from "@/lib/db/client";
import { formations } from "@/lib/db/schema";
import { eligibility } from "@/lib/exam/eligibility";
import { EDUCATION_NAME } from "@/lib/labels";
import { KINDS } from "@/lib/sscasn/documents";
import { biodataSchema } from "@/lib/sscasn/schemas";
import { loadSimulations } from "@/lib/sscasn/store";
import { aiAccess, aiMayRead, onlySamples } from "@/lib/sscasn/verify";
import { cn, formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Simulasi SSCASN" };

const STEPS = { formasi: "Formasi", biodata: "Biodata", dokumen: "Dokumen", meterai: "Meterai", hasil: "Hasil" } as const;
type Step = keyof typeof STEPS;

export default async function SscasnPage({ searchParams }: PageProps<"/dashboard/sscasn">) {
  const { user, profile, vip } = await requireMember("/dashboard/sscasn");
  const { langkah, formasi } = await searchParams;
  const list = await asUser(user.id, (tx) => tx.select().from(formations).orderBy(formations.positionTitle, formations.agencyName));
  const { current, earlier } = await loadSimulations(user);
  const wanted = typeof formasi === "string" && list.some((f) => f.id === formasi) ? formasi : null;

  if (!current || wanted || langkah === "baru") {
    return (
      <div className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Simulasi pendaftaran SSCASN</h1>
        <p className="mt-3 mb-10 max-w-2xl text-lg text-muted">Banyak pelamar gugur sebelum ujian karena dokumennya. Latih pendaftarannya di sini, lalu lihat apakah berkasnya Memenuhi Syarat (MS) atau Tidak Memenuhi Syarat (TMS) menurut aturan 2026.</p>
        <StartForms formations={list} initial={wanted ?? profile.targetFormationId ?? ""} isDemo={user.isDemo} ai={aiAccess() !== "off"} used={!vip && !!profile.freeCheckUsedAt} />
        {current && <p className="mt-12"><Link href="/dashboard/sscasn" className="font-medium underline underline-offset-4">Kembali ke simulasi yang sedang berjalan</Link></p>}
      </div>
    );
  }

  const { simulation, formation } = current;
  const biodata = biodataSchema.safeParse(simulation.biodata);
  const done: Record<Step, boolean> = { formasi: true, biodata: biodata.success, dokumen: KINDS.every((k) => simulation.documents[k]), meterai: !!simulation.placement, hasil: !!simulation.checkedAt };
  const step: Step = typeof langkah === "string" && langkah in STEPS ? (langkah as Step) : ((Object.keys(STEPS) as Step[]).find((s) => !done[s]) ?? "hasil");
  const fit = biodata.success ? eligibility(formation, biodata.data.educationLevel, biodata.data.majorName) : "unknown";
  const samples = onlySamples(simulation.documents);

  return (
    <div className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
      <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Simulasi pendaftaran SSCASN</h1>
      <p className="mt-2 text-lg text-muted">{formation.positionTitle}, {formation.agencyName}</p>

      <nav aria-label="Langkah pendaftaran" className="mt-8 border-b-2 border-print">
        <ol className="flex pt-1 max-sm:justify-between sm:gap-1">
          {(Object.keys(STEPS) as Step[]).map((s) => (
            <li key={s}>
              <Link href={`/dashboard/sscasn?langkah=${s}`} aria-current={s === step ? "step" : undefined} className={cn("relative flex h-11 items-center gap-2 rounded-t-md px-2 font-medium whitespace-nowrap max-sm:text-sm sm:px-4", s === step ? "bg-print text-white" : "hover:bg-ground")}>
                <span aria-hidden className={cn("size-3.5 rounded-full border-2 max-sm:hidden", s === step ? "border-white" : "border-print", done[s] && (s === step ? "bg-white" : "bg-pencil border-pencil"))} />
                {STEPS[s]}{done[s] && <span className="sr-only">, sudah diisi</span>}
              </Link>
            </li>
          ))}
        </ol>
      </nav>

      <div className="py-8">
        {step === "formasi" && (
          <>
            <FormationStep key={formation.id} id={simulation.id} current={formation.id} formations={list} />
            <p className="mt-6 max-w-2xl">Syarat formasi ini: {formation.educationLevels.map((l) => EDUCATION_NAME[l]).join(" atau ")} {formation.requiredMajors.join(", ")}.</p>
            {(fit === "level" || fit === "major") && <p className="mt-2 max-w-2xl font-medium text-danger">{fit === "level" ? "Jenjang" : "Jurusan"} di biodatamu tidak termasuk, jadi hasilnya pasti TMS.</p>}
          </>
        )}
        {step === "biodata" && <BiodataStep key={simulation.id} id={simulation.id} biodata={simulation.biodata} />}
        {step === "dokumen" && <DocumentsStep key={simulation.id} id={simulation.id} documents={simulation.documents} isDemo={user.isDemo} />}
        {step === "meterai" && <StampPractice key={simulation.id} id={simulation.id} saved={simulation.placement} letter={{ name: simulation.biodata.fullName || profile.fullName, agency: formation.agencyName, position: formation.positionTitle }} />}
        {step === "hasil" && (
          <div className="space-y-10">
            {simulation.checkedAt && simulation.checkedBy && <Result verdict={simulation.verdict} findings={simulation.auditNotes} checkedBy={simulation.checkedBy} />}
            <VerifyPanel key={simulation.id} id={simulation.id} documents={simulation.documents} ready={biodata.success} ai={aiMayRead(simulation.documents)} personal={!samples} checked={!!simulation.checkedAt} />
          </div>
        )}
      </div>

      <footer className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-4 border-t pt-6">
        <Link href="/dashboard/sscasn?langkah=baru" className="font-medium underline underline-offset-4">Mulai simulasi baru</Link>
        <ForgetButton />
        {!samples && <p className="text-sm text-muted">Dokumenmu disimpan di ruang privat yang hanya bisa dibuka akunmu, sampai kamu menghapusnya atau memulai simulasi baru.</p>}
      </footer>

      {earlier.length > 0 && (
        <section className="mt-12">
          <h2 className="text-2xl font-bold tracking-tight">Simulasi sebelumnya</h2>
          <ul className="mt-4 divide-y border-y">
            {earlier.map(({ simulation: s, formation: f }) => (
              <li key={s.id} className="py-3.5">
                <details>
                  <summary className="flex flex-wrap items-baseline gap-x-4"><strong className={s.verdict === "MS" ? "text-ok" : "text-danger"}>{s.verdict}</strong><span>{f.positionTitle}, {f.agencyName}</span><span className="text-muted sm:ml-auto">{formatDate(s.checkedAt!)}</span></summary>
                  <ul className="mt-3 list-disc space-y-1 pl-5">{s.auditNotes.filter((n) => n.status === "fail").map((n) => <li key={n.id}>{n.detail}</li>)}{s.verdict === "MS" && <li>Semua yang diperiksa sudah benar.</li>}</ul>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
