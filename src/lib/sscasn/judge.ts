import { eligibility } from "../exam/eligibility";
import { EDUCATION_NAME, type EducationLevel } from "../labels";
import { DOCUMENTS, KINDS, type DocumentKind, type Documents } from "./documents";
import { judgePlacement } from "./placement";
import type { Readings } from "./reading";
import type { Biodata, Placement } from "./schemas";

export type Finding = {
  id: string;
  /** "tip" never decides the verdict. */
  status: "ok" | "fail" | "unknown" | "tip";
  title: string;
  detail: string;
  /** What to do about it, for everything that is not right. */
  fix?: string;
};
export type Verdict = "MS" | "TMS" | null;

/** Statements a person ticks when they check a document themselves. Each stands for one or more findings. */
export const SELF_CHECKS = {
  "ktp-readable": { kind: "ktp", text: "Semua tulisan di KTP terbaca dan tidak ada sudut yang terpotong" },
  "ktp-name": { kind: "ktp", text: "Nama di biodata sama persis dengan nama di KTP" },
  "transcript-readable": { kind: "transcript", text: "Semua halaman transkrip ada, urut, dan terbaca" },
  "transcript-name": { kind: "transcript", text: "Nama di transkrip sama dengan nama di KTP" },
  "transcript-degree": { kind: "transcript", text: "Jenjang dan jurusan di transkrip sama dengan biodata" },
  "letter-readable": { kind: "letter", text: "Seluruh surat lamaran terbaca dan memakai format terbaru" },
  "letter-name": { kind: "letter", text: "Nama di surat sama dengan nama di KTP" },
  "letter-agency": { kind: "letter", text: "Surat ditujukan kepada instansi yang saya lamar" },
  "letter-statement": { kind: "letter", text: "Surat sudah memuat pernyataan pelamar" },
  "letter-signed": { kind: "letter", text: "Surat sudah saya tanda tangani" },
  "letter-stamp": { kind: "letter", text: "Meterai terpasang dan letaknya benar terhadap tanda tangan" },
} as const satisfies Record<string, { kind: DocumentKind; text: string }>;
export type SelfCheckId = keyof typeof SELF_CHECKS;
export type SelfChecks = Partial<Record<SelfCheckId, boolean>>;

/** ANDI  pratama, S.Kom. and Andi Pratama are the same person. M. and Muhammad are not the same text, and committees do ask. */
export const plainName = (name: string) => name.toUpperCase().replace(/,.*$/, "").replace(/[^\p{L}\s]/gu, " ").replace(/\s+/g, " ").trim();
const SMALL_WORDS = new Set(["DAN", "DI", "REPUBLIK", "INDONESIA", "YTH", "MENTERI", "KEMENTERIAN", "KEPALA", "KETUA", "BADAN", "LEMBAGA", "PEMERINTAH", "GUBERNUR", "BUPATI", "WALI", "WALIKOTA", "KOTA", "KABUPATEN", "PROVINSI", "PEJABAT", "PEMBINA", "KEPEGAWAIAN"]);
const keyWords = (text: string) => new Set(plainName(text).split(" ").filter((w) => w && !SMALL_WORDS.has(w)));

/** "Menteri Pendidikan Tinggi, Sains, dan Teknologi" is the minister of the ministry with those words in its name. */
export function sameAgency(addressee: string, agency: string): boolean {
  // keyWords() drops what follows a comma, which is a degree in a name but a part of the title here.
  const [said, wanted] = [keyWords(addressee.replaceAll(",", " ")), keyWords(agency.replaceAll(",", " "))];
  // BKN is made of small words only, so there the whole title is compared.
  if (!wanted.size) return plainName(addressee.replaceAll(",", " ")).includes(plainName(agency.replaceAll(",", " ")));
  // Both ways: the audit board (Pemeriksa Keuangan) has every word of the finance ministry (Keuangan), and one more.
  const shared = [...wanted].filter((w) => said.has(w)).length;
  return shared / wanted.size >= 0.6 && shared / said.size > 0.5;
}

const plainMajor = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

type Formation = { agencyName: string; positionTitle: string; educationLevels: EducationLevel[]; requiredMajors: string[] };
type Input = { formation: Formation; biodata: Biodata; documents: Documents; placement: Placement | null; readings?: Partial<Readings>; self?: SelfChecks };

/**
 * The verdict, from what is known. A machine or the person reads the documents; this decides, and always the same way.
 * MS only when everything has been checked and is right. One wrong thing is TMS. Something nobody has looked at yet
 * leaves the verdict open.
 */
export function judge({ formation, biodata, documents, placement, readings = {}, self = {} }: Input): { verdict: Verdict; findings: Finding[] } {
  const findings: Finding[] = [];
  const add = (id: string, status: Finding["status"], title: string, detail: string, fix?: string) => findings.push({ id, status, title, detail, ...(fix && status !== "ok" && { fix }) });
  const check = (id: string, ok: boolean, title: string, good: string, bad: string, fix: string) => add(id, ok ? "ok" : "fail", title, ok ? good : bad, fix);

  const fit = eligibility(formation, biodata.educationLevel, biodata.majorName);
  const degree = `${EDUCATION_NAME[biodata.educationLevel]} ${biodata.majorName}`;
  check("formation-fit", fit === "fits", "Kesesuaian pendidikan", `${degree} termasuk dalam syarat formasi.`,
    fit === "level" ? `Formasi ini meminta ${formation.educationLevels.map((l) => EDUCATION_NAME[l]).join(" atau ")}, sedangkan pendidikanmu ${EDUCATION_NAME[biodata.educationLevel]}.` : `${biodata.majorName} tidak ada dalam daftar jurusan formasi ini: ${formation.requiredMajors.join(", ")}.`,
    "Pilih formasi yang mencantumkan jenjang dan jurusanmu. Jurusan yang mirip tetap tidak diterima.");

  for (const kind of KINDS) {
    const { name } = DOCUMENTS[kind];
    if (!documents[kind]) {
      add(`${kind}-file`, "fail", name, `${name} belum diunggah.`, `Unggah ${name} dalam format ${DOCUMENTS[kind].format}, paling besar ${DOCUMENTS[kind].maxKb} KB.`);
      continue;
    }
    const reading = readings[kind];
    if (reading) byReading[kind](reading as never, { formation, biodata, check });
    else bySelf(kind, self, add);
  }

  if (!placement) add("placement", "tip", "Latihan meterai", "Kamu belum mencoba menempatkan meterai.", "Coba di langkah Meterai sebelum memasang meterai sungguhan.");
  else {
    const { ok, message } = judgePlacement(placement);
    add("placement", ok ? "ok" : "tip", "Latihan meterai", message, "Ulangi latihannya. Meterai sungguhan yang salah tempat tidak bisa dipakai lagi.");
  }

  const has = (status: Finding["status"]) => findings.some((f) => f.status === status);
  return { verdict: has("fail") ? "TMS" : has("unknown") ? null : "MS", findings };
}

type Check = (id: string, ok: boolean, title: string, good: string, bad: string, fix: string) => void;
type Context = { formation: Formation; biodata: Biodata; check: Check };

function readable(kind: DocumentKind, isRight: boolean, r: { legible: boolean; complete: boolean }, check: Check): boolean {
  const { name } = DOCUMENTS[kind];
  if (!isRight) {
    check(`${kind}-readable`, false, name, "", `Berkas ini tampaknya bukan ${name}.`, "Unggah dokumen yang benar pada kolomnya. Salah kolom termasuk penyebab TMS.");
    return false;
  }
  check(`${kind}-readable`, r.legible && r.complete, name, "Lengkap dan terbaca.", r.legible ? "Ada bagian yang terpotong atau tertutup." : "Tulisannya tidak terbaca dengan jelas.", "Pindai ulang dokumen aslinya, berwarna, lurus, dengan keempat sudut terlihat.");
  return true;
}

function sameName(id: string, title: string, found: string | null, { biodata, check }: Context, where: string) {
  check(id, !!found && plainName(found) === plainName(biodata.fullName), title, `Nama di ${where} sama dengan biodata.`,
    found ? `Di ${where} tertulis "${found}", di biodata "${biodata.fullName}".` : `Nama tidak ditemukan di ${where}.`,
    "Isi biodata persis seperti KTP. Kalau dokumennya yang salah, siapkan surat keterangan dari penerbitnya.");
}

const byReading: { [K in DocumentKind]: (r: Readings[K], context: Context) => void } = {
  ktp(r, c) {
    if (readable("ktp", r.isIdentityCard, r, c.check)) sameName("ktp-name", "Nama di KTP", r.name, c, "KTP");
  },
  transcript(r, c) {
    if (!readable("transcript", r.isTranscript, r, c.check)) return;
    sameName("transcript-name", "Nama di transkrip", r.name, c, "transkrip");
    const [level, major] = [c.biodata.educationLevel, c.biodata.majorName];
    const seen = [r.level && r.level !== "OTHER" ? EDUCATION_NAME[r.level] : null, r.major].filter(Boolean).join(" ");
    c.check("transcript-degree", r.level === level && !!r.major && plainMajor(r.major) === plainMajor(major), "Jenjang dan jurusan", `Transkrip menyebut ${seen}, sama dengan biodata.`,
      seen ? `Transkrip menyebut ${seen}, di biodata ${EDUCATION_NAME[level]} ${major}.` : "Jenjang dan jurusan tidak ditemukan di transkrip.", "Isi jenjang dan jurusan persis seperti di transkrip dan ijazah.");
  },
  letter(r, c) {
    if (!readable("letter", r.isApplicationLetter, r, c.check)) return;
    sameName("letter-name", "Nama di surat lamaran", r.name, c, "surat lamaran");
    c.check("letter-agency", !!r.addressee && sameAgency(r.addressee, c.formation.agencyName), "Tujuan surat", `Ditujukan kepada ${r.addressee}.`,
      r.addressee ? `Surat ditujukan kepada ${r.addressee}, padahal kamu melamar ke ${c.formation.agencyName}.` : "Instansi tujuan tidak ditemukan di surat.", "Tulis ulang suratnya memakai format dari instansi yang kamu lamar.");
    c.check("letter-statement", r.hasStatement, "Pernyataan pelamar", "Surat sudah memuat pernyataan.", "Surat ini belum memuat pernyataan pelamar.", "Mulai CPNS 2026, surat lamaran dan surat pernyataan menjadi satu dokumen. Jangan memakai format 2024.");
    c.check("letter-signed", r.signed, "Tanda tangan", "Surat sudah ditandatangani.", "Tanda tangan tidak ditemukan.", "Tanda tangani dulu, baru bubuhkan e-Meterai. Tanda tangan basah dan digital sama-sama boleh.");
    const right = r.stamp === "ELECTRONIC" ? r.signatureOnStamp === "NONE" : r.stamp === "PAPER" && r.signatureOnStamp === "PARTLY";
    c.check("letter-stamp", right, "Meterai", r.stamp === "ELECTRONIC" ? "e-Meterai terpasang dan tidak tertutup tanda tangan." : "Meterai tempel terpasang, dan tanda tangan mengenainya sebagian.",
      r.stamp === "NONE" ? "Meterai tidak ditemukan." : r.stamp === "ELECTRONIC" ? "Tanda tangan mengenai e-Meterai, sehingga kode QR-nya bisa gagal dibaca." : "Tanda tangan harus berada sebagian di atas meterai tempel dan sebagian di atas kertas.",
      r.stamp === "NONE" ? "Bubuhkan satu meterai Rp10.000, tempel atau elektronik, yang belum pernah dipakai." : "Buat ulang suratnya dengan meterai baru. Meterai yang sudah terpasang tidak bisa dipindahkan.");
  },
};

const SELF_FIX: Record<SelfCheckId, string> = {
  "ktp-readable": "Pindai ulang KTP asli, berwarna, dengan keempat sudut terlihat.", "ktp-name": "Isi biodata persis seperti KTP.",
  "transcript-readable": "Gabungkan semua halaman transkrip dalam satu PDF.", "transcript-name": "Minta perbaikan atau surat keterangan dari kampus.", "transcript-degree": "Isi jenjang dan jurusan persis seperti di transkrip.",
  "letter-readable": "Pakai format 2026 dari instansi yang kamu lamar.", "letter-name": "Tulis nama persis seperti KTP.", "letter-agency": "Tulis ulang surat untuk instansi yang kamu lamar.",
  "letter-statement": "Gabungkan pernyataan ke dalam surat lamaran.", "letter-signed": "Tanda tangani surat sebelum membubuhkan e-Meterai.", "letter-stamp": "Pasang meterai Rp10.000 yang baru sesuai latihan di langkah Meterai.",
};

/** Only the first letter: KTP stays KTP. */
const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

function bySelf(kind: DocumentKind, self: SelfChecks, add: (id: string, status: Finding["status"], title: string, detail: string, fix?: string) => void) {
  for (const [id, { kind: of, text }] of Object.entries(SELF_CHECKS) as [SelfCheckId, (typeof SELF_CHECKS)[SelfCheckId]][]) {
    if (of !== kind) continue;
    const answer = self[id];
    add(id, answer === undefined ? "unknown" : answer ? "ok" : "fail", DOCUMENTS[kind].name, answer === undefined ? `Belum diperiksa: ${lower(text)}.` : answer ? `${text}.` : `Belum terpenuhi: ${lower(text)}.`, SELF_FIX[id]);
  }
}
