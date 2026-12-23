import type { Figure, Shape, Subtest } from "./types";

/** Three questions for the front page. They are in no package, because their answers are sent to the browser. */
export type Sample = { subtest: Subtest; text: string; figure?: Figure; options: { text: string; score: number; figure?: Shape[] }[]; why: string };

const clock = (r: number): Shape[] => [{ t: "circle", s: 80 }, { t: "arrow", s: 52, r }];

export const SAMPLES: Sample[] = [
  { subtest: "TKP", text: "Sistem antrean mati, dan belasan warga sudah menunggu sejak pagi. Kamu petugas loketnya. Apa yang kamu lakukan?",
    options: [
      { text: "Memberi tahu warga bahwa sistem sedang diperbaiki dan meminta mereka bersabar menunggu.", score: 3 },
      { text: "Mencatat urutan warga secara manual, melayani yang bisa diproses, dan memberi perkiraan waktu.", score: 5 },
      { text: "Menutup loket sampai sistem pulih agar tidak terjadi kesalahan data.", score: 1 },
      { text: "Mencatat nomor telepon warga dan menghubungi mereka saat sistem sudah pulih.", score: 4 },
      { text: "Menghubungi tim teknis berkali-kali supaya perbaikannya lebih cepat selesai.", score: 2 },
    ],
    why: "Di TKP semua pilihan bernilai, dari 1 sampai 5. Yang tertinggi tetap melayani dan memberi kepastian." },
  { subtest: "TIU", text: "Gambar berikutnya dalam rangkaian ini adalah ....",
    figure: { layout: "row", cells: [clock(0), clock(90), clock(180), null] },
    options: [
      { text: "Panah ke kanan", score: 0, figure: clock(90) },
      { text: "Panah ke kiri atas", score: 0, figure: clock(315) },
      { text: "Panah ke bawah", score: 0, figure: clock(180) },
      { text: "Panah ke kiri", score: 5, figure: clock(270) },
      { text: "Panah ke atas", score: 0, figure: clock(0) },
    ],
    why: "Panah berputar 90 derajat searah jarum jam. Di TIU hanya jawaban yang benar bernilai 5, sisanya 0." },
  { subtest: "TWK", text: "Sila Pancasila yang menjadi dasar musyawarah dalam mengambil keputusan bersama adalah sila ....",
    options: [{ text: "Pertama", score: 0 }, { text: "Kedua", score: 0 }, { text: "Ketiga", score: 0 }, { text: "Keempat", score: 5 }, { text: "Kelima", score: 0 }],
    why: "Sila keempat: kerakyatan yang dipimpin oleh hikmat kebijaksanaan dalam permusyawaratan/perwakilan." },
];
