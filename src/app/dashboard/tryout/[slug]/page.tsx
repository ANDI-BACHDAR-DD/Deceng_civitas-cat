import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { StartButton } from "@/components/exam-room/start-button";
import { Button } from "@/components/ui/button";
import { requireMember } from "@/lib/auth";
import { PACKAGES } from "@/lib/bank/index";
import { ensureBank } from "@/lib/bank/load";
import { SUBTESTS } from "@/lib/bank/types";
import { closeExpired } from "@/lib/exam/engine";
import { loadRunning } from "@/lib/exam/results";
import { SUBTEST_NAME } from "@/lib/labels";

export const metadata: Metadata = { title: "Mulai tryout" };

export default async function TryoutPage({ params }: PageProps<"/dashboard/tryout/[slug]">) {
  const { slug } = await params;
  const pack = PACKAGES.find((p) => p.slug === slug);
  if (!pack) notFound();
  const { user, profile } = await requireMember(`/dashboard/tryout/${slug}`);
  await Promise.all([ensureBank(), closeExpired(user)]);
  const running = await loadRunning(user);
  const parts = SUBTESTS.map((subtest) => ({ subtest, count: pack.questions.filter((q) => q.subtest === subtest).length })).filter((p) => p.count);
  const limits = pack.passing;
  const limit = (subtest: (typeof parts)[number]["subtest"]) => (limits && subtest !== "SKB" ? limits[subtest.toLowerCase() as "twk" | "tiu" | "tkp"] : null);
  return (
    <div className="mx-auto max-w-6xl px-5 py-10 sm:px-8">
      <p><Link href="/dashboard" className="font-medium underline underline-offset-4">Kembali ke dasbor</Link></p>
      <h1 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">{pack.title}</h1>
      <p className="mt-2 max-w-2xl text-lg text-muted">{pack.description}</p>

      <div className="mt-10 grid gap-x-14 gap-y-10 lg:grid-cols-2">
        <section>
          <h2 className="text-2xl font-bold tracking-tight">{pack.questions.length} soal dalam {pack.minutes} menit</h2>
          <table className="mt-4 w-full text-left">
            <thead className="text-sm text-muted"><tr className="border-b-2 border-print"><th scope="col" className="py-2 pr-4 font-medium">Subtes</th><th scope="col" className="py-2 pr-4 font-medium">Soal</th><th scope="col" className="py-2 pr-4 font-medium">Poin</th><th scope="col" className="py-2 font-medium">Ambang batas</th></tr></thead>
            <tbody>{parts.map(({ subtest, count }) => (
              <tr key={subtest} className="border-b"><th scope="row" className="py-3 pr-4 font-semibold">{subtest}<span className="block text-sm font-normal text-muted">{SUBTEST_NAME[subtest]}</span></th>
                <td className="py-3 pr-4">{count}</td><td className="py-3 pr-4">{subtest === "TKP" ? "1 sampai 5" : "5 atau 0"}</td><td className="py-3 font-bold">{limit(subtest) ?? "Tidak ada"}</td></tr>
            ))}</tbody>
          </table>
          <p className="mt-4 text-muted">Tidak ada pengurangan nilai. Soal yang kosong bernilai 0, jadi jawab semuanya.</p>
        </section>
        <section>
          <h2 className="text-2xl font-bold tracking-tight">Sebelum mulai</h2>
          <ul className="mt-4 list-disc space-y-3 pl-5 marker:text-print">
            <li>Waktu dijaga server dan terus berjalan walau halamannya ditutup. Saat habis, ujian selesai sendiri.</li>
            <li>Jawaban yang tersimpan tidak hilang. Kalau koneksi putus, lanjutkan saja. Jawabanmu dikirim setelah tersambung lagi.</li>
            <li>Ada dua tampilan yang bisa ditukar kapan saja. Di Tampilan klasik, jawaban baru tersimpan setelah kamu menekan Simpan dan lanjutkan, seperti di CAT. Di Mode fokus, jawaban langsung tersimpan.</li>
            <li>Meninggalkan halaman ujian, misalnya membuka tab lain, dihitung dan ditampilkan di hasil. Nilaimu tidak dikurangi.</li>
          </ul>
        </section>
      </div>

      <section className="mt-12 border-t pt-8">
        {running?.packageId === pack.id ? (
          <><p className="mb-4 text-lg">Kamu sudah memulai paket ini, dan waktunya masih berjalan.</p><Button asChild size="lg"><Link href={`/exam/${running.id}`}>Lanjutkan ujian</Link></Button></>
        ) : running ? (
          <><p className="mb-4 text-lg">Kamu masih mengerjakan {running.title}. Selesaikan dulu ujian itu.</p><Button asChild size="lg"><Link href={`/exam/${running.id}`}>Lanjutkan {running.title}</Link></Button></>
        ) : !pack.isFree && !profile.isPro ? (
          <p className="text-lg">Paket ini untuk anggota VIP. Pembayaran VIP masih dibangun, jadi paketnya belum bisa dibuka.</p>
        ) : <StartButton packageId={pack.id} minutes={pack.minutes} />}
      </section>
    </div>
  );
}
