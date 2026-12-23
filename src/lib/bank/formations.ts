import { stableId } from "./index";

/**
 * Formations for practice. The agencies and positions exist, but quotas and applicant numbers are invented and do not
 * describe any real opening. Every page that shows them has to say so.
 */
const IT = ["Teknologi Informasi", "Teknik Informatika", "Informatika", "Ilmu Komputer", "Sistem Informasi", "Teknik Komputer"];
const row = (agency: string, position: string, region: string, levels: string[], majors: string[], quota: number, applicants: number) =>
  ({ id: stableId(`formation:${agency}:${position}:${region}`), agency, position, region, levels, majors, quota, applicants });

export const FORMATIONS = [
  row("Kementerian Pendidikan Tinggi, Sains, dan Teknologi", "Pranata Komputer Ahli Pertama", "DKI Jakarta", ["S1", "D4"], IT, 8, 1124),
  row("Badan Pusat Statistik", "Pranata Komputer Ahli Pertama", "DI Yogyakarta", ["S1", "D4"], [...IT, "Statistika", "Komputasi Statistik"], 4, 512),
  row("Kementerian Komunikasi dan Digital", "Pranata Komputer Ahli Pertama", "DKI Jakarta", ["S1", "D4"], IT, 12, 2316),
  row("Pemerintah Kabupaten Sleman", "Pranata Komputer Ahli Pertama", "DI Yogyakarta", ["S1", "D4"], IT, 2, 334),
  row("Pemerintah Provinsi Nusa Tenggara Timur", "Pranata Komputer Ahli Pertama", "Nusa Tenggara Timur", ["S1", "D4"], IT, 5, 118),
  row("Kementerian Kesehatan", "Pranata Komputer Terampil", "Jawa Tengah", ["D3"], ["Teknik Informatika", "Manajemen Informatika", "Teknik Komputer"], 6, 742),
  row("Badan Pemeriksa Keuangan", "Pemeriksa Ahli Pertama", "DKI Jakarta", ["S1", "D4"], ["Akuntansi", "Hukum", "Ilmu Ekonomi", "Manajemen", "Teknologi Informasi"], 20, 4210),
  row("Badan Pengawasan Keuangan dan Pembangunan", "Auditor Ahli Pertama", "Jawa Timur", ["S1", "D4"], ["Akuntansi", "Manajemen", "Ilmu Ekonomi"], 10, 1685),
  row("Lembaga Administrasi Negara", "Analis Kebijakan Ahli Pertama", "DKI Jakarta", ["S1"], ["Administrasi Publik", "Ilmu Pemerintahan", "Hukum", "Ilmu Politik"], 5, 968),
  row("Kementerian Hukum", "Analis Hukum Ahli Pertama", "DKI Jakarta", ["S1"], ["Hukum"], 15, 5120),
  row("Badan Kepegawaian Negara", "Analis SDM Aparatur Ahli Pertama", "Jawa Barat", ["S1"], ["Psikologi", "Manajemen", "Administrasi Publik"], 6, 1440),
  row("Pemerintah Kota Surabaya", "Arsiparis Terampil", "Jawa Timur", ["D3"], ["Kearsipan", "Administrasi Perkantoran"], 3, 205),
  row("Badan Meteorologi, Klimatologi, dan Geofisika", "Pranata Komputer Ahli Pertama", "Sulawesi Selatan", ["S1", "D4"], IT, 3, 287),
  row("Kementerian Keuangan", "Pranata Komputer Ahli Pertama", "DKI Jakarta", ["S1", "S2"], IT, 10, 2954),
] as const;

export type Formation = (typeof FORMATIONS)[number];
/** What the demo candidate is aiming for. */
export const DEMO_FORMATION = FORMATIONS[0];
