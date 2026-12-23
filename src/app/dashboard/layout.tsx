import Link from "next/link";
import type { ReactNode } from "react";
import { Disclaimer } from "@/components/disclaimer";
import { Logo } from "@/components/logo";
import { SubmitButton } from "@/components/ui/submit-button";
import { requireMember } from "@/lib/auth";
import { logout } from "../auth/actions";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const { profile } = await requireMember();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b bg-paper">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-5 sm:px-8">
          <Logo href="/dashboard" />
          <Link href="/dashboard/profile" className="ml-auto truncate font-medium underline-offset-4 hover:underline"><span className="max-sm:hidden">{profile.fullName}</span><span className="sm:hidden">Profil</span></Link>
          <form action={logout}><SubmitButton pendingText="Keluar" variant="outline" size="sm">Keluar</SubmitButton></form>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <Disclaimer />
    </div>
  );
}
