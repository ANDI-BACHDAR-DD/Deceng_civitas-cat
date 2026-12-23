import Link from "next/link";
import { DemoButton } from "@/components/auth-forms";
import { Disclaimer } from "@/components/disclaimer";
import { Ladder } from "@/components/exam/ladder";
import { SampleExam } from "@/components/landing/sample-exam";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Plans } from "@/components/vip/plans";
import { AUTHOR } from "@/lib/author";
import { FORMATIONS } from "@/lib/bank/formations";
import { PACKAGES } from "@/lib/bank/index";
import { DEMO_PROFILE, demoRuns } from "@/lib/demo/data";
import { simulatedParticipants } from "@/lib/demo/participants";
import { meetsPassingGrade, scoreExam, skbSlots } from "@/lib/exam/scoring";
import { SUBTEST_NAME } from "@/lib/labels";
import { formatNumber } from "@/lib/utils";

/** The demo candidate's last exam, worked out from the same data the demo is built from, so this page cannot disagree with it. */
function demoResult() {
  const formation = FORMATIONS.find((f) => f.id === DEMO_PROFILE.targetFormationId)!;
  const last = demoRuns().filter((r) => r.ranked).at(-1)!;
  const scores = scoreExam(last.answers.map((a) => ({ subtest: a.question.subtest, points: a.points })));
  const limits = PACKAGES[0]!.passing!;
  const order = (s: { twk: number; tiu: number; tkp: number }) => (s.twk + s.tiu + s.tkp) * 1_000_000 + s.tkp * 1000 + s.tiu;
  const field = [...simulatedParticipants().filter((p) => p.formation === formation.id && meetsPassingGrade(p, limits)), scores].sort((a, b) => order(b) - order(a));
  const slots = skbSlots(formation.quota);
  const edge = field[slots - 1]!;
  return { formation, total: scores.total, rank: field.indexOf(scores) + 1, participants: field.length, slots, lastTotal: edge.twk + edge.tiu + edge.tkp };
}

const RULES = [
  { subtest: "TWK", questions: 30, points: "5 jika benar, 0 jika salah", limit: 65, max: 150 },
  { subtest: "TIU", questions: 35, points: "5 jika benar, 0 jika salah", limit: 80, max: 175 },
  { subtest: "TKP", questions: 45, points: "1 sampai 5, tergantung jawaban", limit: 166, max: 225 },
] as const;

export default function HomePage() {
  const demo = demoResult();
  const total = PACKAGES.reduce((sum, p) => sum + p.questions.length, 0);
  return (
    <>
      <header className="mx-auto flex max-w-6xl items-center px-5 py-5 sm:px-8">
        <Logo />
        <Button asChild variant="outline" size="sm" className="ml-auto"><Link href="/login">Masuk</Link></Button>
      </header>
      <main>
        <section className="mx-auto grid max-w-6xl gap-10 px-5 pt-8 pb-16 sm:px-8 lg:grid-cols-[1fr_minmax(0,33rem)] lg:gap-14 lg:pt-12">
          <div className="lg:pt-6">
            <h1 className="text-5xl leading-[1.05] font-extrabold tracking-tight sm:text-6xl">Lolos ambang batas SKD belum tentu ikut SKB.</h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted">Yang melaju hanya peringkat teratas, paling banyak tiga kali kuota formasi. CivitasCAT menilai tryout-mu dengan aturan SKD CPNS 2026, lalu menunjukkan apakah nilaimu sudah cukup untuk formasi yang kamu incar.</p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <DemoButton size="lg" />
              <Button asChild variant="outline" size="lg"><Link href="/signup">Buat akun gratis</Link></Button>
            </div>
          </div>
          <SampleExam />
        </section>

        <section className="bg-ground">
          <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8">
            <h2 className="max-w-3xl text-3xl font-bold tracking-tight">Andi Pratama mendapat {demo.total}. Ambang batasnya terlewati, tetapi ia berada di peringkat {demo.rank} untuk {demo.slots} tempat.</h2>
            <div className="mt-8"><Ladder rank={demo.rank} participants={demo.participants} slots={demo.slots} /></div>
            <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
              <span className="flex items-center gap-2"><span className="size-3 bg-print" />{demo.slots} tempat SKB, nilai terakhir {demo.lastTotal}</span>
              <span className="flex items-center gap-2"><span className="size-3 bg-part ring-1 ring-pencil" />Andi Pratama</span>
              <span className="flex items-center gap-2"><span className="size-3 bg-line" />Lolos ambang batas, tidak ikut SKB</span>
            </div>
            <p className="mt-5 max-w-2xl text-muted">Contoh dari akun demo, orangnya fiktif: {demo.formation.position}, kuota {demo.formation.quota}, dengan peserta simulasi. Kalau nilai totalnya sama, urutan ditentukan oleh TKP, lalu TIU, lalu TWK.</p>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-14 sm:px-8">
          <h2 className="text-3xl font-bold tracking-tight">Dinilai seperti ujian aslinya</h2>
          <p className="mt-2 max-w-2xl text-muted">110 soal dalam 100 menit untuk pelamar kebutuhan umum, menurut KepmenPANRB Nomor 674 Tahun 2026. Ketiga ambang batas harus terlewati sekaligus.</p>
          <div className="mt-6 overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left">
              <thead className="text-sm text-muted"><tr className="border-b-2 border-print">{["Subtes", "Soal", "Poin per soal", "Ambang batas", "Nilai tertinggi"].map((h) => <th key={h} scope="col" className="py-2 pr-4 font-medium">{h}</th>)}</tr></thead>
              <tbody>{RULES.map((r) => (
                <tr key={r.subtest} className="border-b"><th scope="row" className="py-3 pr-4 font-semibold">{r.subtest} <span className="font-normal text-muted">{SUBTEST_NAME[r.subtest]}</span></th>
                  <td className="py-3 pr-4">{r.questions}</td><td className="py-3 pr-4">{r.points}</td><td className="py-3 pr-4 text-lg font-bold">{r.limit}</td><td className="py-3">{r.max}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </section>

        <section className="border-t">
          <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8">
            <h2 className="text-3xl font-bold tracking-tight">Dari pendaftaran sampai soal yang masih salah</h2>
            <ul className="mt-6 grid list-disc gap-x-14 gap-y-3 pl-5 marker:text-print md:grid-cols-2">
              <li>{formatNumber(total)} soal dengan pembahasan: SKD lengkap, SKD mini, dan SKB Pranata Komputer</li>
              <li>Ruang ujian dengan waktu yang dijaga server, dua tampilan, dan jawaban yang tersimpan sendiri</li>
              <li>Hasil tryout per subtes dan per topik, dengan pembahasan setiap soal</li>
              <li>Diagnosis AI, bank kesalahan dengan mode ulangi, dan latihan AI untuk topik terlemah</li>
              <li>Kalkulator peluang ikut SKB di {FORMATIONS.length} formasi simulasi</li>
              <li>Simulasi pendaftaran SSCASN dengan aturan dokumen 2026, latihan menempatkan meterai, dan pemeriksaan berkas contoh oleh AI</li>
            </ul>
          </div>
        </section>

        <section className="bg-ground">
          <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8">
            <h2 className="mb-8 text-3xl font-bold tracking-tight">Mulai gratis, bayar kalau perlu lebih</h2>
            <Plans />
          </div>
        </section>

        <section id="tentang" className="scroll-mt-6">
          <div className="mx-auto grid max-w-6xl gap-x-14 gap-y-6 px-5 py-14 sm:px-8 lg:grid-cols-[1fr_1.5fr]">
            <div>
              <h2 className="text-lg text-muted">Tentang pembuat</h2>
              <p className="mt-1 text-3xl font-bold tracking-tight">{AUTHOR.name}</p>
              <p className="mt-1 text-muted">Full-stack engineer, Yogyakarta</p>
            </div>
            <div className="max-w-2xl space-y-4 leading-relaxed">
              <p>Saya mahasiswa Magister Teknologi Informasi di Universitas Gadjah Mada, dan pernah menjadi back end developer freelance di PT Stechoq Robotika Indonesia.</p>
              <p>CivitasCAT adalah proyek portofolio saya tentang ujian yang waktunya dijaga server, penilaian yang mengikuti peraturan, latihan AI yang diperiksa ulang sebelum ditampilkan, dan pembayaran lewat webhook.</p>
              <div className="flex flex-wrap gap-3 pt-1">
                <Button asChild><a href={AUTHOR.portfolio} target="_blank" rel="me noopener noreferrer">Lihat portofolio</a></Button>
                <Button asChild variant="outline"><a href={AUTHOR.linkedin} target="_blank" rel="me noopener noreferrer">LinkedIn</a></Button>
                <Button asChild variant="outline"><a href={AUTHOR.github} target="_blank" rel="me noopener noreferrer">GitHub</a></Button>
              </div>
            </div>
          </div>
        </section>
      </main>
      <Disclaimer />
    </>
  );
}
