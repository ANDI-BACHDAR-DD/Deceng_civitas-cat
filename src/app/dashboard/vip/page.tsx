import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { VipCheckout } from "@/components/vip/checkout";
import { Plans } from "@/components/vip/plans";
import { requireMember } from "@/lib/auth";
import { midtransConfig } from "@/lib/midtrans";
import { loadPayments } from "@/lib/payments";
import { formatDate, formatRupiah, formatTime } from "@/lib/utils";

export const metadata: Metadata = { title: "VIP" };

const TYPE: Record<string, string> = { qris: "QRIS", other_qris: "QRIS", bank_transfer: "Virtual account", echannel: "Virtual account", permata: "Virtual account", simulasi: "Simulasi" };

export default async function VipPage() {
  const { user, vip } = await requireMember("/dashboard/vip");
  const payments = await loadPayments(user);
  const config = midtransConfig();
  const waiting = payments.find((p) => p.status === "PENDING");
  const history = payments.filter((p) => p.status !== "PENDING");
  return (
    <div className="mx-auto max-w-6xl space-y-14 px-5 py-10 sm:px-8">
      <section>
        <h1 className="max-w-3xl text-3xl leading-tight font-bold tracking-tight sm:text-4xl">{vip ? "Kamu anggota VIP" : "Latihan tanpa batas sampai hari ujian"}</h1>
        {vip ? (
          <>
            <p className="mt-3 max-w-2xl text-lg text-muted">Semua paket, simulasi, dan latihan AI terbuka.{user.isDemo && " Di akun demo, VIP ini hanya berlaku untuk kunjunganmu dan hilang setelah kamu keluar."}</p>
            <div className="mt-6 flex flex-wrap gap-3"><Button asChild><Link href="/dashboard/tryout/skb-prakom-1">Buka paket SKB</Link></Button><Button asChild variant="outline"><Link href="/dashboard/mistakes">Latih topik terlemah</Link></Button></div>
          </>
        ) : (
          <>
            <p className="mt-3 mb-6 max-w-2xl text-lg text-muted">{user.isDemo ? "Di akun demo, pembayaran bisa disimulasikan tanpa uang. Server memeriksa notifikasi bertanda tangan seperti pada pembayaran sungguhan, lalu VIP aktif untuk kunjunganmu saja." : "Bayar sekali dengan QRIS atau transfer virtual account. VIP aktif sendiri setelah pembayaranmu masuk."}</p>
            {config || user.isDemo ? <VipCheckout canPay={!!config} isDemo={user.isDemo} waiting={waiting?.id ?? null} /> : <p className="rounded-md bg-print-soft px-3.5 py-2.5 font-medium">Pembayaran belum dibuka. Semua yang gratis tetap bisa dipakai.</p>}
            {config && !config.production && <p className="mt-4 text-sm text-muted">Midtrans masih dalam mode uji (Sandbox). Tidak ada uang sungguhan yang berpindah, jadi jangan transfer dari rekeningmu.</p>}
            {waiting && config && <p className="mt-2 text-sm text-muted">Pembayaran {waiting.orderId} berlaku sampai {formatDate(waiting.expiresAt)} pukul {formatTime(waiting.expiresAt)} WIB.</p>}
          </>
        )}
      </section>

      <section><h2 className="mb-6 text-2xl font-bold tracking-tight">Gratis dan VIP</h2><Plans /></section>

      {history.length > 0 && (
        <section>
          <h2 className="text-2xl font-bold tracking-tight">Riwayat pembayaran</h2>
          <ul className="mt-4 divide-y border-y">
            {history.map((p) => <li key={p.id} className="flex flex-wrap items-baseline gap-x-6 gap-y-1 py-3.5"><strong className="num">{formatRupiah(p.amount)}</strong><span>{p.status === "REFUNDED" ? "Dikembalikan" : "Lunas"}{p.type && `, ${TYPE[p.type] ?? p.type}`}</span><span className="num text-sm text-muted">{p.orderId}</span><span className="text-muted sm:ml-auto">{formatDate(p.paidAt ?? p.createdAt)}</span></li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
