import "server-only";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { SampleFile } from "./documents";
import type { Biodata } from "./schemas";

/** Checked against the files by a test. Kept here because pages do not carry the files with them. */
export const SAMPLE_SIZES: Record<SampleFile, number> = { "ktp.jpg": 119699, "transkrip.pdf": 142863, "transkrip-bermasalah.pdf": 142857, "surat-lamaran.pdf": 173466, "surat-lamaran-bermasalah.pdf": 101511 };

/** The person on the examples. */
export const SAMPLE_BIODATA: Biodata = { fullName: "Andi Pratama", birthPlace: "Yogyakarta", birthDate: "2001-05-14", educationLevel: "S1", majorName: "Teknologi Informasi", university: "Universitas Contoh Nusantara" };

const path = (file: SampleFile) => join(process.cwd(), "public", "contoh", file);
export const readSample = async (file: SampleFile) => new Uint8Array(await readFile(path(file)));
export const sampleSize = async (file: SampleFile) => (await stat(path(file))).size;
