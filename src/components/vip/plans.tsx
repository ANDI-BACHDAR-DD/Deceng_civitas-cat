import { Check } from "lucide-react";
import { PLANS, VIP_PRICE_IDR } from "@/lib/vip";
import { formatRupiah } from "@/lib/utils";

const List = ({ items }: { items: readonly string[] }) => <ul className="mt-4 space-y-2.5">{items.map((item) => <li key={item} className="flex gap-2.5"><Check className="mt-1 size-4 shrink-0 text-print" aria-hidden />{item}</li>)}</ul>;

export const Plans = () => (
  <div className="grid gap-x-14 gap-y-10 md:grid-cols-2">
    <section>
      <h3 className="text-xl font-bold">Gratis</h3>
      <p className="mt-1 text-3xl font-bold">Rp0</p>
      <List items={PLANS.free} />
    </section>
    <section>
      <h3 className="text-xl font-bold">VIP</h3>
      <p className="mt-1 text-3xl font-bold">{formatRupiah(VIP_PRICE_IDR)} <span className="text-base font-medium text-muted">sekali bayar, tanpa langganan</span></p>
      <List items={["Semua yang gratis", ...PLANS.vip]} />
    </section>
  </div>
);
