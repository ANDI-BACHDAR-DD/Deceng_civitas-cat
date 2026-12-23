import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

const whole = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });
export const formatNumber = (n: number) => whole.format(n);

export const formatRupiah = (n: number | bigint) => `Rp${whole.format(n)}`;

const day = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeZone: "Asia/Jakarta" });
export const formatDate = (date: Date) => day.format(date);

const clock = new Intl.DateTimeFormat("id-ID", { timeStyle: "short", timeZone: "Asia/Jakarta" });
export const formatTime = (date: Date) => clock.format(date);

/** 1 menit 18 detik, or 42 detik. */
export function formatDuration(seconds: number): string {
  const [m, s] = [Math.floor(seconds / 60), Math.round(seconds % 60)];
  return [m && `${m} menit`, (s || !m) && `${s} detik`].filter(Boolean).join(" ");
}
