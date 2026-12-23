import { cn } from "@/lib/utils";

/** One bubble of an answer sheet. Filled with pencil when it is the chosen one. */
export const Bubble = ({ label, filled, className }: { label: string; filled: boolean; className?: string }) => (
  <span className={cn("grid size-8 shrink-0 place-items-center rounded-full border-2 text-sm font-bold transition-colors", filled ? "border-pencil bg-pencil text-white" : "border-print bg-paper text-print", className)}>{label}</span>
);
