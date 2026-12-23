import type { ComponentProps, ReactNode } from "react";

export const Checkbox = ({ children, ...props }: Omit<ComponentProps<"input">, "type" | "className"> & { children: ReactNode }) => (
  <label className="flex cursor-pointer items-start gap-3 leading-snug"><input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-print" {...props} /><span>{children}</span></label>
);
