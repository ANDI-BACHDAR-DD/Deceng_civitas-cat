import type { Metadata } from "next";
import Link from "next/link";
import { ProfileForm } from "@/components/profile-form";
import { requireMember } from "@/lib/auth";
import { asUser } from "@/lib/db/client";
import { formations } from "@/lib/db/schema";

export const metadata: Metadata = { title: "Profil" };

export default async function ProfilePage() {
  const { user, profile } = await requireMember("/dashboard/profile");
  const list = await asUser(user.id, (tx) => tx.select().from(formations).orderBy(formations.positionTitle, formations.agencyName));
  return (
    <div className="mx-auto max-w-2xl px-5 py-10 sm:px-8">
      <p><Link href="/dashboard" className="font-medium underline underline-offset-4">Kembali ke dasbor</Link></p>
      <h1 className="mt-4 text-3xl font-bold tracking-tight">Profil pelamar</h1>
      <p className="mt-2 mb-8 text-muted">Isi sesuai ijazah. Jenjang dan jurusan menentukan formasi yang boleh kamu lamar.{user.isDemo && " Ini akun demo yang dipakai bersama, jadi perubahannya dikembalikan setiap setengah jam."}</p>
      <ProfileForm profile={profile} formations={list} />
    </div>
  );
}
