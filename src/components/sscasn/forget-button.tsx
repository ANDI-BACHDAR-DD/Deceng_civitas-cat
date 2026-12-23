"use client";

import { useTransition } from "react";
import { forget } from "@/app/dashboard/sscasn/actions";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/confirm";

export function ForgetButton() {
  const [pending, startTransition] = useTransition();
  return (
    <Confirm title="Hapus semua simulasi?" description="Semua simulasi, hasil pemeriksaan, dan dokumen yang kamu unggah akan dihapus dan tidak bisa dikembalikan." action="Hapus semua" onConfirm={() => startTransition(() => forget())}
      trigger={<Button variant="link" size="inline" disabled={pending} className="font-medium">{pending ? "Menghapus" : "Hapus semua simulasi dan dokumen"}</Button>} />
  );
}
