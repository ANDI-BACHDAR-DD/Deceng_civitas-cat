import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard } from "@/components/auth-card";
import { GoogleButton, SignupForm } from "@/components/auth-forms";

export const metadata: Metadata = { title: "Daftar" };

export default function SignupPage() {
  return (
    <AuthCard title="Daftar">
      <p className="text-muted">Hanya ingin melihat-lihat? <Link href="/login" className="font-medium text-ink underline underline-offset-4">Demo</Link> tidak memerlukan akun.</p>
      <GoogleButton />
      <SignupForm />
      <p className="text-muted">Sudah punya akun? <Link href="/login" className="font-medium text-ink underline underline-offset-4">Masuk</Link></p>
    </AuthCard>
  );
}
