"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const LINKS = [["/dashboard", "Dasbor", "Dasbor"], ["/dashboard/mistakes", "Bank kesalahan", "Kesalahan"], ["/dashboard/formations", "Formasi", "Formasi"], ["/dashboard/sscasn", "Simulasi SSCASN", "SSCASN"]] as const;

export function DashboardNav() {
  const path = usePathname();
  const active = (href: string) => (href === "/dashboard" ? path === href || /^\/dashboard\/(results|tryout)/.test(path) : path.startsWith(href));
  return (
    <nav aria-label="Utama" className="flex gap-1 max-md:order-last max-md:-mx-2 max-md:w-full max-md:pb-2">
      {LINKS.map(([href, name, short]) => <Link key={href} href={href} aria-current={active(href) ? "page" : undefined} className={cn("rounded-md px-2.5 py-1.5 font-medium whitespace-nowrap", active(href) ? "bg-print-soft" : "hover:bg-ground")}><span className="max-lg:hidden">{name}</span><span className="lg:hidden">{short}</span></Link>)}
    </nav>
  );
}
