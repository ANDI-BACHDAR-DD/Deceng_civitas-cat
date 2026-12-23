import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { RetryRound } from "@/components/practice/retry-round";
import { requireMember } from "@/lib/auth";
import { SUBTESTS } from "@/lib/bank/types";
import { loadRound } from "@/lib/practice/mistakes";

export const metadata: Metadata = { title: "Ulangi kesalahan" };

export default async function RetryPage({ searchParams }: PageProps<"/dashboard/mistakes/ulangi">) {
  const { user } = await requireMember("/dashboard/mistakes");
  const { bagian } = await searchParams;
  const subtest = SUBTESTS.find((s) => s === bagian) ?? null;
  const questions = await loadRound(user, subtest);
  if (!questions.length) redirect("/dashboard/mistakes");
  return (
    <div className="mx-auto max-w-3xl px-5 py-10 sm:px-8">
      <p className="mb-6"><Link href="/dashboard/mistakes" className="font-medium underline underline-offset-4">Kembali ke bank kesalahan</Link></p>
      <RetryRound questions={questions} again={`/dashboard/mistakes/ulangi${subtest ? `?bagian=${subtest}` : ""}`} />
    </div>
  );
}
