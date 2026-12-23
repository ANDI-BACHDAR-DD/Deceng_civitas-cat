"use client";

import dynamic from "next/dynamic";

/** The room reads the browser's storage and clock before it can draw anything, so it is not rendered on the server. */
export const RoomLoader = dynamic(() => import("./room").then((m) => m.ExamRoom), {
  ssr: false,
  loading: () => <p role="status" className="grid min-h-dvh place-items-center text-lg text-muted">Menyiapkan soal</p>,
});
