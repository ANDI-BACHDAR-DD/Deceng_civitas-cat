import type { Placement } from "./schemas";

/** The practice letter is a sheet of 210 by 297. All boxes are in millimetres. */
export const SHEET = { width: 210, height: 297 };
export type Box = { x: number; y: number; width: number; height: number };
export const SIGNATURE: Box = { x: 122, y: 225, width: 46, height: 16 };
/** Everything printed: letter head and body, "Hormat saya,", and the name under the signature. */
export const TEXT: Box[] = [{ x: 20, y: 18, width: 170, height: 186 }, { x: 122, y: 206, width: 34, height: 6 }, { x: 122, y: 254, width: 46, height: 7 }];
export const STAMP = { electronic: { width: 28, height: 28 }, paper: { width: 24, height: 32 } } as const;
export type StampType = keyof typeof STAMP;

const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

export type PlacementResult = { ok: boolean; message: string };

/**
 * The two kinds of stamp follow opposite rules. A paper stamp counts only when the signature runs over its edge, partly
 * on the stamp and partly on the paper. An electronic one carries a QR code, so nothing may touch it.
 */
export function judgePlacement({ type, x, y }: Placement): PlacementResult {
  const box: Box = { x, y, ...STAMP[type] };
  const bad = (message: string) => ({ ok: false, message });
  if (x + box.width > SHEET.width || y + box.height > SHEET.height) return bad("Meterai keluar dari tepi kertas.");
  if (TEXT.some((t) => overlap(box, t) > 0)) return bad("Meterai menutupi tulisan. Pindahkan ke ruang kosong di dekat tanda tangan.");
  const touched = overlap(box, SIGNATURE) / (SIGNATURE.width * SIGNATURE.height);
  if (type === "electronic") {
    if (touched > 0) return bad("Tanda tangan mengenai e-Meterai. Kode QR-nya bisa gagal dibaca, jadi keduanya harus berdampingan.");
    const gap = SIGNATURE.x - (x + box.width);
    const beside = y < SIGNATURE.y + SIGNATURE.height && y + box.height > SIGNATURE.y;
    if (gap < 0 || gap > 45 || !beside) return bad("Letakkan e-Meterai tepat di sebelah kiri tanda tangan, bukan jauh darinya.");
    return { ok: true, message: "Tepat. e-Meterai berdampingan di kiri tanda tangan dan tidak menutupi apa pun." };
  }
  if (touched === 0) return bad("Tanda tangan belum mengenai meterai tempel. Sebagian goresannya harus berada di atas meterai.");
  if (touched > 0.75) return bad("Hampir seluruh tanda tangan berada di atas meterai. Sebagian harus tetap di kertas.");
  return { ok: true, message: "Tepat. Tanda tangan berada sebagian di atas meterai dan sebagian di atas kertas." };
}
