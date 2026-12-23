import type { Metadata } from "next";
import Link from "next/link";
import { SubmitButton } from "@/components/ui/submit-button";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { requireMember } from "@/lib/auth";
import { asUser } from "@/lib/db/client";
import { formations } from "@/lib/db/schema";
import { chancesFor } from "@/lib/exam/chances";
import { applicantsPerPlace, searchFormations, SORTS, type FormationRow, type Sort } from "@/lib/exam/formation-search";
import { loadLatestScore } from "@/lib/exam/results";
import { meetsPassingGrade } from "@/lib/exam/scoring";
import { EDUCATION_NAME } from "@/lib/labels";
import { cn, formatNumber } from "@/lib/utils";
import { aimFor } from "./actions";

export const metadata: Metadata = { title: "Formasi" };

const LIMITS = { twk: 65, tiu: 80, tkp: 166 };
const MAXIMUM = { twk: 150, tiu: 175, tkp: 225 };
const SUBTESTS = ["twk", "tiu", "tkp"] as const;

export default async function FormationsPage({ searchParams }: PageProps<"/dashboard/formations">) {
  const { user, profile } = await requireMember("/dashboard/formations");
  const params = await searchParams;
  const param = (name: string) => (typeof params[name] === "string" ? params[name] : "");
  const list = await asUser(user.id, (tx) => tx.select().from(formations));
  const latest = await loadLatestScore(user.id);

  // The score of the last tryout, until another one is typed in.
  const typed = SUBTESTS.map((key) => (/^\d{1,3}$/.test(param(key)) ? Math.min(MAXIMUM[key], Number(param(key))) : null));
  const asked = typed.some((n) => n !== null);
  const score = asked ? { twk: typed[0] ?? 0, tiu: typed[1] ?? 0, tkp: typed[2] ?? 0 } : latest;
  const passed = !!score && meetsPassingGrade(score, LIMITS);
  const chances = score && passed ? await chancesFor({ total: score.twk + score.tiu + score.tkp, tkp: score.tkp, tiu: score.tiu }, new Map(list.map((f) => [f.id, f.quotaCount]))) : null;

  const known = !!profile.educationLevel && !!profile.majorName;
  const onlyFitting = known && param("semua") !== "1";
  const sort: Sort = param("urut") in SORTS ? (param("urut") as Sort) : "chance";
  const rows = searchFormations(list, { query: param("q"), region: param("daerah"), onlyFitting, sort, level: profile.educationLevel, major: profile.majorName, chances });
  const inside = rows.filter((r) => r.chance?.inside).length;

  return (
    <div className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
      <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Formasi dan peluangmu</h1>
      <p className="mt-3 max-w-2xl text-lg text-muted">
        {!score ? "Isi nilai SKD untuk melihat di formasi mana nilaimu cukup untuk ikut SKB."
          : !passed ? `Dengan nilai ${score.twk + score.tiu + score.tkp}, masih ada ambang batas yang belum terlewati, jadi belum ada formasi yang bisa dituju.`
          : `Dengan nilai ${score.twk + score.tiu + score.tkp}, kamu masuk tiga kali kuota di ${inside} dari ${rows.length} formasi di bawah.`}
      </p>
      <p className="mt-2 text-sm text-muted">Kuota, pelamar, dan pesaingnya simulasi, bukan data BKN. Jangan dipakai untuk memilih formasi sungguhan.</p>

      <form className="mt-8 space-y-4 rounded-lg bg-ground p-4 sm:p-5">
        <fieldset className="flex flex-wrap items-end gap-3">
          <legend className="mb-2 font-semibold">Hitung peluang dengan nilai</legend>
          {SUBTESTS.map((key) => (
            <label key={key} className="w-24 text-sm font-medium">{key.toUpperCase()}
              <Input key={score?.[key]} name={key} type="number" inputMode="numeric" min={0} max={MAXIMUM[key]} step={key === "tkp" ? 1 : 5} defaultValue={score?.[key]} className="num mt-1" />
            </label>
          ))}
          {latest && !asked && <p className="pb-2.5 text-sm text-muted">Dari tryout lengkap terakhirmu.</p>}
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr_auto] sm:items-end">
          <label className="text-sm font-medium">Cari<Input name="q" type="search" defaultValue={param("q")} placeholder="Instansi, jabatan, atau jurusan" className="mt-1" /></label>
          <label className="text-sm font-medium">Penempatan
            <Select name="daerah" defaultValue={param("daerah")} className="mt-1"><option value="">Semua daerah</option>{[...new Set(list.map((f) => f.placementRegion))].sort().map((r) => <option key={r}>{r}</option>)}</Select>
          </label>
          <label className="text-sm font-medium">Urutkan
            <Select name="urut" defaultValue={sort} className="mt-1">{Object.entries(SORTS).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</Select>
          </label>
          <Button type="submit">Tampilkan</Button>
        </div>
        {known
          ? <label className="flex items-center gap-2.5"><input type="checkbox" name="semua" value="1" defaultChecked={!onlyFitting} className="size-5 accent-print" />Tampilkan juga formasi yang tidak menerima {EDUCATION_NAME[profile.educationLevel!]} {profile.majorName}</label>
          : <p className="text-sm"><Link href="/dashboard/profile" className="font-medium underline underline-offset-4">Isi jenjang dan jurusanmu</Link> supaya formasi yang tidak sesuai disembunyikan.</p>}
      </form>

      <ul className="mt-8 divide-y border-y">
        {rows.map((f) => <Row key={f.id} formation={f} isTarget={f.id === profile.targetFormationId} />)}
        {!rows.length && <li className="py-10 text-muted">Tidak ada formasi yang cocok. Hapus kata pencarian, atau tampilkan juga formasi yang tidak menerima jurusanmu.</li>}
      </ul>
    </div>
  );
}

function Row({ formation: f, isTarget }: { formation: FormationRow; isTarget: boolean }) {
  const c = f.chance;
  return (
    <li className="grid gap-x-8 gap-y-4 py-6 lg:grid-cols-[1fr_19rem]">
      <div>
        <h2 className="text-xl leading-snug font-bold">{f.positionTitle}</h2>
        <p className="mt-0.5">{f.agencyName}, {f.placementRegion}</p>
        <p className="mt-2 max-w-2xl text-sm text-muted">{f.educationLevels.map((l) => EDUCATION_NAME[l]).join(" atau ")}: {f.requiredMajors.join(", ")}</p>
        {(f.fit === "level" || f.fit === "major") && <p className="mt-2 text-sm font-semibold text-danger">{f.fit === "level" ? "Jenjangmu tidak diterima di formasi ini." : "Jurusanmu tidak diterima di formasi ini."}</p>}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {isTarget ? <span className="flex h-9 items-center gap-2 text-sm font-semibold"><span className="size-3 rounded-full bg-pencil" />Formasi incaranmu</span>
            : <form action={aimFor}><input type="hidden" name="formationId" value={f.id} /><SubmitButton size="sm" variant="outline" pendingText="Menyimpan">Jadikan incaran</SubmitButton></form>}
          <Link href={`/dashboard/sscasn?formasi=${f.id}`} className="text-sm font-medium underline underline-offset-4">Simulasikan pendaftarannya</Link>
        </div>
      </div>
      <div className="num">
        <p className="flex justify-between gap-4"><span className="text-muted">Kuota</span><span>{f.quotaCount} orang</span></p>
        <p className="mt-1 flex justify-between gap-4"><span className="text-muted">Persaingan</span><span>1 : {formatNumber(Math.round(applicantsPerPlace(f)))}</span></p>
        {c && (
          <>
            <p className="mt-1 flex justify-between gap-4"><span className="text-muted">Peringkatmu</span><span>{c.rank} untuk {c.slots} tempat SKB</span></p>
            <p className={cn("mt-3 rounded-md px-3 py-2 font-semibold", c.inside ? "bg-ok-soft text-[#0f5232]" : "bg-ground")}>
              {c.inside ? "Nilaimu cukup untuk ikut SKB" : `Belum cukup. Nilai terakhir yang masuk ${c.lastTotal}`}
            </p>
          </>
        )}
      </div>
    </li>
  );
}
