import type { Metadata } from "next";
import Link from "next/link";
import { Ladder } from "@/components/exam/ladder";
import { ScoreBars, scoreRows } from "@/components/exam/score-bars";
import { Button } from "@/components/ui/button";
import { requireMember } from "@/lib/auth";
import { loadDashboard } from "@/lib/exam/results";
import { cn, formatDate, formatNumber } from "@/lib/utils";

export const metadata: Metadata = { title: "Dasbor" };

const FULL = { twk: 30, tiu: 35, tkp: 45 };
type Data = Awaited<ReturnType<typeof loadDashboard>>;

/** The one sentence that matters, for each way an exam can end. */
function verdict({ latest, standing, formation }: Data): { title: string; text: string } {
  if (!latest) return { title: "Kamu belum mengerjakan tryout lengkap", text: "Hasil pertamamu akan muncul di sini: nilai per subtes, posisimu di antara peserta lain, dan topik yang perlu dilatih." };
  if (!latest.isPassedPg) return { title: `Nilaimu ${latest.total}, tetapi ada ambang batas yang belum terlewati`, text: "Satu subtes di bawah batas sudah cukup untuk gugur, berapa pun nilai totalnya." };
  const place = standing?.formation;
  if (!place || !formation) return { title: `Nilaimu ${latest.total}, lolos ambang batas`, text: "Pilih formasi incaranmu untuk melihat apakah nilaimu cukup untuk ikut SKB." };
  if (place.rank <= place.slots) return { title: `Nilaimu ${latest.total}, cukup untuk ikut SKB`, text: `Kamu di peringkat ${place.rank}, dan ${place.slots} teratas berhak ikut.` };
  const short = Math.max(0, (place.lastTotal ?? latest.total) - latest.total);
  return { title: `Nilaimu ${latest.total}, lolos ambang batas tetapi belum cukup untuk SKB`, text: `Kamu di peringkat ${place.rank}, sedangkan tempatnya ${place.slots}. ${short ? `Nilai terakhir yang masuk ${place.lastTotal}, ${short}\u00a0poin di atasmu.` : "Nilaimu sama dengan yang terakhir masuk, tetapi kalah pada TKP atau TIU."}` };
}

export default async function DashboardPage() {
  const { user, profile } = await requireMember();
  const data = await loadDashboard(user.id, profile.targetFormationId);
  const { latest, standing, formation, attempts, packages, topics } = data;
  const { title, text } = verdict(data);
  const place = standing?.formation;
  const weakest = topics.slice(0, 6);
  return (
    <div className="mx-auto max-w-6xl space-y-14 px-5 py-10 sm:px-8">
      <section>
        <h1 className="max-w-3xl text-3xl leading-tight font-bold tracking-tight sm:text-4xl">{title}</h1>
        <p className="mt-3 max-w-2xl text-lg text-muted">{text}</p>
        {!formation && <Button asChild className="mt-5"><Link href="/dashboard/formations">Pilih formasi incaran</Link></Button>}
        {place && (
          <div className="mt-8">
            <Ladder rank={place.rank} participants={place.participants} slots={place.slots} />
            <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
              <span className="flex items-center gap-2"><span className="size-3 bg-print" />{place.slots} tempat SKB</span>
              <span className="flex items-center gap-2"><span className="size-3 bg-part ring-1 ring-pencil" />Kamu</span>
              <span className="flex items-center gap-2"><span className="size-3 bg-line" />Lolos ambang batas, tidak ikut SKB</span>
            </div>
          </div>
        )}
      </section>

      <div className="grid gap-x-14 gap-y-12 lg:grid-cols-[3fr_2fr]">
        {latest && (
          <section>
            <h2 className="text-2xl font-bold tracking-tight">Tryout lengkap terakhir</h2>
            <p className="mt-1 mb-5 text-muted">{latest.pack.title}, {formatDate(latest.submittedAt!)}. Garis tegak menandai ambang batas.</p>
            <ScoreBars rows={scoreRows({ twk: latest.scoreTwk, tiu: latest.scoreTiu, tkp: latest.scoreTkp }, FULL, { twk: latest.pack.passingGradeTwk!, tiu: latest.pack.passingGradeTiu!, tkp: latest.pack.passingGradeTkp! })} />
            {standing && <p className="mt-5">Di antara semua formasi, kamu di peringkat <strong>{formatNumber(standing.national.rank)}</strong> dari {formatNumber(standing.national.participants)} peserta, termasuk peserta simulasi.</p>}
            <Button asChild variant="outline" className="mt-5"><Link href={`/dashboard/results/${latest.id}`}>Lihat pembahasan 110 soal</Link></Button>
          </section>
        )}
        {formation && (
          <section>
            <h2 className="text-2xl font-bold tracking-tight">Formasi incaran</h2>
            <p className="mt-1 mb-5 text-muted">Angkanya simulasi, bukan data BKN.</p>
            <p className="text-lg leading-snug font-semibold">{formation.positionTitle}</p>
            <p className="leading-snug">{formation.agencyName}, {formation.placementRegion}</p>
            <dl className="mt-4 divide-y border-y">
              {[["Kuota", `${formation.quotaCount} orang`], ["Tempat SKB", `${formation.quotaCount * 3} orang`], ["Pelamar tahun lalu", `${formatNumber(formation.historicalApplicants)} orang`], ["Persaingan", `1 : ${formatNumber(Math.round(formation.historicalApplicants / formation.quotaCount))}`]].map(([name, value]) => (
                <div key={name} className="flex justify-between gap-4 py-2.5"><dt className="text-muted">{name}</dt><dd className="num font-semibold">{value}</dd></div>
              ))}
            </dl>
            <p className="mt-4 flex flex-wrap gap-x-6 gap-y-2 font-medium"><Link href="/dashboard/formations" className="underline underline-offset-4">Bandingkan dengan formasi lain</Link><Link href={`/dashboard/sscasn?formasi=${formation.id}`} className="underline underline-offset-4">Simulasikan pendaftaran</Link></p>
          </section>
        )}
      </div>

      {weakest.length > 0 && (
        <section>
          <h2 className="text-2xl font-bold tracking-tight">Topik yang paling banyak kehilangan poin</h2>
          <p className="mt-1 text-muted">Dari semua tryout yang sudah kamu selesaikan.</p>
          <ul className="mt-5 grid gap-x-14 gap-y-4 md:grid-cols-2">
            {weakest.map((t) => {
              const share = Math.round((t.points / t.max) * 100);
              return (
                <li key={`${t.subtest}${t.topic}`}>
                  <p className="flex items-baseline gap-2"><span className="font-semibold">{t.topic}</span><span className="text-sm text-muted">{t.subtest}</span><span className="num ml-auto">{t.points} dari {t.max} poin</span></p>
                  <div className="mt-1.5 h-2.5 rounded-sm bg-print-soft"><div className="h-full rounded-sm bg-print" style={{ width: `${share}%` }} /></div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section>
        <h2 className="text-2xl font-bold tracking-tight">Paket tryout</h2>
        <p className="mt-1 max-w-2xl text-muted">Ruang ujiannya sedang dibangun, jadi paket belum bisa dimulai. Pembahasan tryout yang sudah selesai bisa dibuka dari riwayat.</p>
        <ul className="mt-5 divide-y border-y">
          {packages.map((p) => {
            const best = attempts.filter((a) => a.packageId === p.id).reduce<number | null>((top, a) => Math.max(top ?? 0, a.total), null);
            return (
              <li key={p.id} className="grid gap-x-8 gap-y-1 py-4 md:grid-cols-[1fr_auto] md:items-center">
                <div><p className="text-lg font-semibold">{p.title} {!p.isFree && <span className="ml-1 rounded bg-part px-1.5 py-0.5 text-sm">VIP</span>}</p><p className="max-w-2xl text-muted">{p.description}</p></div>
                <p className="num md:text-right">{p.totalQuestions} soal, {p.durationMinutes} menit<br /><span className="text-muted">{best === null ? "Belum dikerjakan" : `Nilai terbaik ${best}`}</span></p>
              </li>
            );
          })}
        </ul>
      </section>

      {attempts.length > 0 && (
        <section>
          <h2 className="text-2xl font-bold tracking-tight">Riwayat</h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left">
              <thead className="text-sm text-muted"><tr className="border-b-2 border-print">{["Tryout", "Tanggal", "TWK", "TIU", "TKP", "Total", "Hasil"].map((h) => <th key={h} scope="col" className="py-2 pr-4 font-medium">{h}</th>)}</tr></thead>
              <tbody>{attempts.map((a) => {
                const under = (score: number, limit: number | null) => limit !== null && score < limit && "font-bold text-danger";
                return (
                  <tr key={a.id} className="border-b">
                    <td className="py-3 pr-4"><Link href={`/dashboard/results/${a.id}`} className="font-medium underline underline-offset-4">{a.pack.title}</Link></td>
                    <td className="py-3 pr-4 whitespace-nowrap">{formatDate(a.submittedAt!)}</td>
                    <td className={cn("py-3 pr-4", under(a.scoreTwk, a.pack.passingGradeTwk))}>{a.scoreTwk}</td>
                    <td className={cn("py-3 pr-4", under(a.scoreTiu, a.pack.passingGradeTiu))}>{a.scoreTiu}</td>
                    <td className={cn("py-3 pr-4", under(a.scoreTkp, a.pack.passingGradeTkp))}>{a.scoreTkp}</td>
                    <td className="py-3 pr-4 font-bold">{a.total}</td>
                    <td className="py-3 whitespace-nowrap">{a.isPassedPg === null ? "Selesai" : a.isPassedPg ? "Lolos ambang batas" : "Belum lolos"}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
