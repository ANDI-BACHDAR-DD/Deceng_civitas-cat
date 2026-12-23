import Link from "next/link";
import type { ReactNode } from "react";
import { DashboardNav } from "@/components/dashboard-nav";
import { Disclaimer } from "@/components/disclaimer";
import { Logo } from "@/components/logo";
import { SubmitButton } from "@/components/ui/submit-button";
import { requireMember } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { logout } from "../auth/actions";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const { profile, vip } = await requireMember();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b bg-paper">
        <div className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center gap-x-2.5 px-5 max-md:pt-3 md:gap-x-6 sm:px-8">
          <Logo href="/dashboard" />
          <DashboardNav />
          <Link href="/dashboard/vip" className={cn("ml-auto rounded px-2 py-1 text-sm font-bold", vip ? "bg-part" : "border border-line hover:bg-ground")}>{!vip && <span className="max-sm:hidden">Jadi </span>}VIP</Link>
          <Link href="/dashboard/profile" className=" max-w-48 truncate font-medium underline-offset-4 hover:underline"><span className="max-sm:hidden">{profile.fullName}</span><span className="sm:hidden">Profil</span></Link>
          <form action={logout}><SubmitButton pendingText="Keluar" variant="outline" size="sm" className="max-sm:px-2.5">Keluar</SubmitButton></form>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <Disclaimer />
    </div>
  );
}
