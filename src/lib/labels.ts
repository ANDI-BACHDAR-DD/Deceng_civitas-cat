import type { Subtest } from "./bank/types";

export const EDUCATION_LEVELS = ["SMA", "D3", "D4", "S1", "S2"] as const;
export type EducationLevel = (typeof EDUCATION_LEVELS)[number];
export const SUBTEST_NAME: Record<Subtest, string> = { TWK: "Tes Wawasan Kebangsaan", TIU: "Tes Intelegensia Umum", TKP: "Tes Karakteristik Pribadi", SKB: "Seleksi Kompetensi Bidang" };
export const EDUCATION_NAME: Record<EducationLevel, string> = { SMA: "SMA/SMK sederajat", D3: "D-3", D4: "D-4", S1: "S-1", S2: "S-2" };
export const PROVINCES = [
  "Aceh", "Sumatera Utara", "Sumatera Barat", "Riau", "Kepulauan Riau", "Jambi", "Bengkulu", "Sumatera Selatan", "Kepulauan Bangka Belitung", "Lampung",
  "Banten", "DKI Jakarta", "Jawa Barat", "Jawa Tengah", "DI Yogyakarta", "Jawa Timur", "Bali", "Nusa Tenggara Barat", "Nusa Tenggara Timur",
  "Kalimantan Barat", "Kalimantan Tengah", "Kalimantan Selatan", "Kalimantan Timur", "Kalimantan Utara",
  "Sulawesi Utara", "Gorontalo", "Sulawesi Tengah", "Sulawesi Barat", "Sulawesi Selatan", "Sulawesi Tenggara", "Maluku", "Maluku Utara",
  "Papua", "Papua Barat", "Papua Barat Daya", "Papua Tengah", "Papua Pegunungan", "Papua Selatan",
] as const;
