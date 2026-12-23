import { z } from "zod";
import { EDUCATION_LEVELS } from "../labels";

// Apart from the code that uses them, so that pages which only need the types do not load Zod.
export const biodataSchema = z.object({
  fullName: z.string().trim().min(2, "Masukkan nama sesuai KTP.").max(80, "Gunakan paling banyak 80 karakter."),
  birthPlace: z.string().trim().min(2, "Masukkan tempat lahir.").max(60, "Gunakan paling banyak 60 karakter."),
  birthDate: z.iso.date("Masukkan tanggal lahir."),
  educationLevel: z.enum(EDUCATION_LEVELS, "Pilih jenjang pendidikan."),
  majorName: z.string().trim().min(2, "Masukkan jurusan sesuai ijazah.").max(120, "Gunakan paling banyak 120 karakter."),
  university: z.string().trim().min(2, "Masukkan nama perguruan tinggi atau sekolah.").max(120, "Gunakan paling banyak 120 karakter."),
});
export type Biodata = z.infer<typeof biodataSchema>;

export const placementSchema = z.object({
  type: z.enum(["electronic", "paper"]),
  x: z.number().min(0).max(210),
  y: z.number().min(0).max(297),
});
export type Placement = z.infer<typeof placementSchema>;
