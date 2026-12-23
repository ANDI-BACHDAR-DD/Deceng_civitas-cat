import type { Standing } from "./leaderboard";

type Finished = { total: number; isPassedPg: boolean | null };

/** The one sentence that matters, for each way a full tryout can end. */
export function verdict(latest: Finished | null, standing: Standing | null, hasFormation: boolean): { title: string; text: string } {
  if (!latest) return { title: "Kamu belum mengerjakan tryout lengkap", text: "Hasil pertamamu akan muncul di sini: nilai per subtes, posisimu di antara peserta lain, dan topik yang perlu dilatih." };
  if (!latest.isPassedPg) return { title: `Nilaimu ${latest.total}, tetapi ada ambang batas yang belum terlewati`, text: "Satu subtes di bawah batas sudah cukup untuk gugur, berapa pun nilai totalnya." };
  const place = standing?.formation;
  if (!place || !hasFormation) return { title: `Nilaimu ${latest.total}, lolos ambang batas`, text: "Pilih formasi incaranmu untuk melihat apakah nilaimu cukup untuk ikut SKB." };
  if (place.rank <= place.slots) return { title: `Nilaimu ${latest.total}, cukup untuk ikut SKB`, text: `Kamu di peringkat ${place.rank}, dan ${place.slots} teratas berhak ikut.` };
  const short = Math.max(0, (place.lastTotal ?? latest.total) - latest.total);
  return { title: `Nilaimu ${latest.total}, lolos ambang batas tetapi belum cukup untuk SKB`, text: `Kamu di peringkat ${place.rank}, sedangkan tempatnya ${place.slots}. ${short ? `Nilai terakhir yang masuk ${place.lastTotal}, ${short}\u00a0poin di atasmu.` : "Nilaimu sama dengan yang terakhir masuk, tetapi kalah pada TKP atau TIU."}` };
}
