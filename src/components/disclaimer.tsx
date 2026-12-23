import { AUTHOR } from "@/lib/author";

const LINKS = [["Portofolio", AUTHOR.portfolio], ["LinkedIn", AUTHOR.linkedin], ["Kode sumber", AUTHOR.source]] as const;

/** The footer of the landing page and the dashboard: what this site is not, and who made it. */
export const Disclaimer = () => (
  <footer className="border-t text-sm text-muted">
    <div className="mx-auto max-w-6xl px-5 py-6 sm:px-8">
      <p>
        CivitasCAT adalah tempat latihan yang dibuat sendiri dan tidak berhubungan dengan BKN, Kementerian PANRB, atau portal SSCASN. Kuota, jumlah pelamar, dan peserta lain di sini adalah data simulasi. Soalnya buatan sendiri, bukan soal ujian yang bocor.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
        <p>Proyek portofolio oleh <span className="font-semibold text-ink">{AUTHOR.name}</span></p>
        {LINKS.map(([label, href]) => (
          <a key={label} href={href} target="_blank" rel="me noopener noreferrer" className="py-1 underline underline-offset-4 hover:text-ink">{label}</a>
        ))}
      </div>
    </div>
  </footer>
);
