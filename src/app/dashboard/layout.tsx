import Link from "next/link";
import type { ReactNode } from "react";
import { DashboardNav } from "@/components/dashboard-nav";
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
        <div className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center gap-x-4 px-5 max-md:pt-3 md:gap-x-6 sm:px-8">
          <Logo href="/dashboard" />
          <DashboardNav />
          <Link href="/dashboard/profile" className="ml-auto max-w-48 truncate font-medium underline-offset-4 hover:underline"><span className="max-sm:hidden">{profile.fullName}</span><span className="sm:hidden">Profil</span></Link>
          <form action={logout}><SubmitButton pendingText="Keluar" variant="outline" size="sm">Keluar</SubmitButton></form>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <Disclaimer />
    </div>
  );
}
