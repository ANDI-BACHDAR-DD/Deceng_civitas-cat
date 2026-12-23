import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { RoomLoader } from "@/components/exam-room/loader";
import { requireMember } from "@/lib/auth";
import { loadRoom } from "@/lib/exam/engine";

export const metadata: Metadata = { title: "Ujian" };

export default async function ExamPage({ params }: PageProps<"/exam/[attemptId]">) {
  const { attemptId } = await params;
  if (!z.uuid().safeParse(attemptId).success) notFound();
  const { user } = await requireMember(`/exam/${attemptId}`);
  const room = await loadRoom(user, attemptId);
  if (!room) notFound();
  if (room === "over") redirect(`/dashboard/results/${attemptId}`);
  return <RoomLoader room={room} />;
}
