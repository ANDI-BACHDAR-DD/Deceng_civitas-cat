"use client";

import { LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import type { Checkout } from "@/lib/payments";
import { post } from "@/lib/post";
import { loadSnap } from "@/lib/snap-client";

type Busy = "pay" | "check" | "simulate" | null;
const ASK_EVERY_MS = 5_000;
const ASK_TIMES = 24;

/** Opens Midtrans, then asks our server until the payment has arrived. What the popup says is never taken as proof. */
export function VipCheckout({ canPay, isDemo, waiting }: { canPay: boolean; isDemo: boolean; waiting: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string>();
  const [note, setNote] = useState<string>();
  const [watching, setWatching] = useState<string | null>(null);

  async function check(paymentId: string, quiet = false) {
    const { data, error } = await post<{ status: string }>("/api/payments/status", { paymentId });
    if (data && data.status !== "PENDING") {
      setWatching(null);
      setNote(data.status === "SETTLEMENT" ? undefined : "Pembayaran ini sudah berakhir tanpa dibayar. Kamu bisa memulai lagi.");
      router.refresh();
    } else if (!quiet) {
      if (error) setError(error);
      else setNote("Pembayaranmu belum masuk. Kalau baru saja membayar, tunggu sebentar lalu periksa lagi.");
    }
  }
  const ask = useEffectEvent((id: string) => check(id, true));
  useEffect(() => {
    if (!watching) return;
    let times = 0;
    const timer = setInterval(() => {
      if (++times > ASK_TIMES) return clearInterval(timer);
      void ask(watching);
    }, ASK_EVERY_MS);
    return () => clearInterval(timer);
  }, [watching]);

  async function run(kind: Exclude<Busy, null>, work: () => Promise<void>) {
    setBusy(kind);
    setError(undefined);
    setNote(undefined);
    await work();
    setBusy(null);
  }

  const pay = () => run("pay", async () => {
    const { data, error } = await post<Checkout>("/api/payments/vip");
    if (!data) return setError(error);
    try {
      const snap = await loadSnap(data.scriptUrl, data.clientKey);
      const watch = () => { setWatching(data.paymentId); setNote("Menunggu kabar dari Midtrans. Halaman ini memeriksa sendiri."); };
      snap.pay(data.token, { onSuccess: () => { watch(); void check(data.paymentId, true); }, onPending: watch, onClose: watch, onError: () => setError("Pembayaran gagal. Coba lagi dengan cara bayar lain.") });
    } catch {
      setError("Halaman pembayaran Midtrans tidak bisa dimuat. Matikan pemblokir iklan untuk situs ini, lalu coba lagi.");
    }
  });
  const simulate = () => run("simulate", async () => {
    const { error } = await post("/api/payments/simulate");
    if (error) setError(error);
    else router.refresh();
  });

  const label = (kind: Busy, text: string, wait: string) => (busy === kind ? <><LoaderCircle className="animate-spin" aria-hidden />{wait}</> : text);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        {isDemo && <Button size="lg" onClick={simulate} disabled={!!busy}>{label("simulate", "Simulasikan pembayaran", "Memproses")}</Button>}
        {canPay && <Button size="lg" variant={isDemo ? "outline" : "default"} onClick={pay} disabled={!!busy}>{label("pay", waiting ? "Lanjutkan pembayaran" : "Bayar dengan QRIS atau VA", "Membuka Midtrans")}</Button>}
        {waiting && canPay && <Button size="lg" variant="outline" onClick={() => run("check", () => check(waiting))} disabled={!!busy}>{label("check", "Periksa status", "Memeriksa")}</Button>}
      </div>
      <div aria-live="polite" className="max-w-xl space-y-3">
        {note && <p className="rounded-md bg-print-soft px-3.5 py-2.5">{note}</p>}
        <FormMessage>{error}</FormMessage>
      </div>
    </div>
  );
}
