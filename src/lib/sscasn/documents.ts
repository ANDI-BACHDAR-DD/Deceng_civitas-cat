/**
 * What applicants upload for the 2026 selection: BKN merged the application letter with the statement, dropped the
 * diploma and the photo, and accepts paper and electronic duty stamps. Agencies may ask for more.
 * Size limits are the ones shown in SSCASN, as reported by the press in November and December 2026.
 */
export const DOCUMENTS = {
  ktp: { name: "KTP", format: "JPG", types: ["image/jpeg"], accept: ".jpg,.jpeg", maxKb: 200, hint: "Foto atau pindaian KTP asli, berwarna, keempat sudutnya terlihat." },
  transcript: { name: "Transkrip nilai", format: "PDF", types: ["application/pdf"], accept: ".pdf", maxKb: 1000, hint: "Pindaian transkrip asli, semua halaman dalam satu berkas." },
  letter: { name: "Surat lamaran", format: "PDF", types: ["application/pdf"], accept: ".pdf", maxKb: 1000, hint: "Satu surat yang sudah memuat pernyataan, bertanda tangan dan bermeterai Rp10.000." },
} as const;
export type DocumentKind = keyof typeof DOCUMENTS;
export const KINDS = Object.keys(DOCUMENTS) as DocumentKind[];
/** Smaller files are refused by SSCASN, because they are usually unreadable. */
export const MIN_KB = 80;

export type StoredDocument = {
  /** The file's own name, shown back to the person. */
  name: string; size: number; type: string;
  /** Set for the example documents, which live in public/contoh and not in storage. */
  sample?: SampleFile;
  /** Where an uploaded file is in the bucket. */
  path?: string;
};
export type Documents = Partial<Record<DocumentKind, StoredDocument>>;

export const SAMPLE_FILES = ["ktp.jpg", "transkrip.pdf", "transkrip-bermasalah.pdf", "surat-lamaran.pdf", "surat-lamaran-bermasalah.pdf"] as const;
export type SampleFile = (typeof SAMPLE_FILES)[number];
export const SAMPLE_SETS = {
  good: { ktp: "ktp.jpg", transcript: "transkrip.pdf", letter: "surat-lamaran.pdf" },
  flawed: { ktp: "ktp.jpg", transcript: "transkrip-bermasalah.pdf", letter: "surat-lamaran-bermasalah.pdf" },
} as const satisfies Record<string, Record<DocumentKind, SampleFile>>;
export type SampleSet = keyof typeof SAMPLE_SETS;

/** What a file is, from its first bytes. Its name and the type a browser claims can be anything. */
export function sniff(bytes: Uint8Array): string | null {
  const starts = (...codes: number[]) => codes.every((c, i) => bytes[i] === c);
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) return "application/pdf";
  return null;
}

/** Why SSCASN would refuse this file at the upload button, or null when it would take it. */
export function refuse(kind: DocumentKind, bytes: Uint8Array): string | null {
  const { name, format, types, maxKb } = DOCUMENTS[kind];
  const kb = Math.ceil(bytes.byteLength / 1024);
  const type = sniff(bytes);
  if (!type || !(types as readonly string[]).includes(type)) return `${name} harus berupa ${format}. Mengganti akhiran nama berkas tidak mengubah isinya: simpan ulang sebagai ${format}.`;
  if (kb > maxKb) return `Berkas ini ${kb} KB, batasnya ${maxKb} KB. Perkecil resolusi pindaiannya. Kompres sebelum membubuhkan e-Meterai, bukan sesudahnya.`;
  if (kb < MIN_KB) return `Berkas ini hanya ${kb} KB, minimalnya ${MIN_KB} KB. Pindai ulang dengan resolusi lebih tinggi supaya tulisannya terbaca.`;
  return null;
}
