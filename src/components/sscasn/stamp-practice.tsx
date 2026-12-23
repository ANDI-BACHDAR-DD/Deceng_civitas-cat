"use client";

import Link from "next/link";
import { useRef, useState, useTransition, type KeyboardEvent, type PointerEvent } from "react";
import { savePlacement } from "@/app/dashboard/sscasn/actions";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import { judgePlacement, SHEET, SIGNATURE, STAMP, type Box, type StampType } from "@/lib/sscasn/placement";
import type { Placement } from "@/lib/sscasn/schemas";
import { cn } from "@/lib/utils";

const NAMES: Record<StampType, string> = { electronic: "e-Meterai", paper: "Meterai tempel" };
/** Off to the side, where it is wrong for both kinds. */
const START = { x: 24, y: 252 };
const STEP = 3;
const at = (b: Box) => ({ left: `${(b.x / SHEET.width) * 100}%`, top: `${(b.y / SHEET.height) * 100}%`, width: `${(b.width / SHEET.width) * 100}%`, height: `${(b.height / SHEET.height) * 100}%` });

type Letter = { name: string; agency: string; position: string };

/** A letter to practise on. The stamp is moved with the finger, the mouse or the arrow keys. */
export function StampPractice({ id, saved, letter }: { id: string; saved: Placement | null; letter: Letter }) {
  const [place, setPlace] = useState<Placement>(saved ?? { type: "electronic", ...START });
  const [message, setMessage] = useState<{ error?: string; success?: string }>({});
  const [pending, startTransition] = useTransition();
  const sheet = useRef<HTMLDivElement>(null);
  const grip = useRef<{ x: number; y: number } | null>(null);
  const size = STAMP[place.type];
  const result = judgePlacement(place);
  const untouched = !saved && place.x === START.x && place.y === START.y;

  const move = (x: number, y: number) => {
    setMessage({});
    setPlace((p) => ({ ...p, x: Math.round(Math.min(SHEET.width - size.width, Math.max(0, x)) * 10) / 10, y: Math.round(Math.min(SHEET.height - size.height, Math.max(0, y)) * 10) / 10 }));
  };
  /** Pointer position in millimetres on the sheet. */
  const point = (e: PointerEvent) => {
    const r = sheet.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * SHEET.width, y: ((e.clientY - r.top) / r.height) * SHEET.height };
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const by = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[e.key];
    if (!by) return;
    e.preventDefault();
    move(place.x + by[0]!, place.y + by[1]!);
  };
  const change = (type: StampType) => { setMessage({}); setPlace({ type, ...START }); };
  const save = () => startTransition(async () => setMessage(await savePlacement(id, place).catch(() => ({ error: "Sambungan terputus. Coba lagi." }))));

  return (
    <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,30rem)_1fr]">
      <div ref={sheet} className="@container relative w-full overflow-hidden rounded-sm border bg-white shadow-[0_1px_8px_rgb(32_38_43/0.12)] select-none" style={{ aspectRatio: `${SHEET.width} / ${SHEET.height}` }}>
        <div aria-hidden className="absolute overflow-hidden leading-[1.5] text-[#3a4146]" style={{ ...at({ x: 20, y: 18, width: 170, height: 186 }), fontSize: "1.95cqw" }}>
          <p className="text-right">Yogyakarta, 5 Desember 2026</p>
          <p className="mt-[2cqw]">Hal: Surat Lamaran dan Pernyataan</p>
          <p className="mt-[2cqw]">Yth. Pimpinan {letter.agency}</p>
          <p className="mt-[3cqw]">Dengan hormat, yang bertanda tangan di bawah ini:</p>
          <p className="mt-[1cqw] pl-[3cqw]">Nama: {letter.name}<br />Jabatan yang dilamar: {letter.position}</p>
          <p className="mt-[2cqw]">mengajukan lamaran untuk mengikuti seleksi pengadaan Pegawai Negeri Sipil pada instansi tersebut.</p>
          <p className="mt-[2cqw]">Bersama ini saya menyatakan dengan sebenarnya bahwa saya:</p>
          <ol className="list-decimal pl-[7cqw]"><li>tidak pernah dipidana penjara berdasarkan putusan pengadilan yang berkekuatan hukum tetap;</li><li>tidak pernah diberhentikan dengan tidak hormat;</li><li>tidak berkedudukan sebagai calon ASN, PNS, prajurit TNI, atau anggota Polri;</li><li>tidak menjadi anggota atau pengurus partai politik; dan</li><li>bersedia ditempatkan di seluruh wilayah Indonesia.</li></ol>
          <p className="mt-[2cqw]">Apabila pernyataan ini tidak benar, saya bersedia menerima akibatnya sesuai peraturan yang berlaku.</p>
          <p className="mt-[2cqw]">Atas perhatiannya, saya ucapkan terima kasih.</p>
        </div>
        <p aria-hidden className="absolute text-[#3a4146]" style={{ ...at({ x: 122, y: 205, width: 60, height: 7 }), fontSize: "1.95cqw" }}>Hormat saya,</p>
        <p aria-hidden className="absolute truncate font-semibold" style={{ ...at({ x: 122, y: 254, width: 70, height: 8 }), fontSize: "1.95cqw" }}>{letter.name}</p>

        <button type="button" aria-label={`${NAMES[place.type]}. Geser dengan tombol panah.`} aria-describedby="stamp-result" onKeyDown={onKeyDown}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); const p = point(e); grip.current = { x: p.x - place.x, y: p.y - place.y }; }}
          onPointerMove={(e) => { if (!grip.current) return; const p = point(e); move(p.x - grip.current.x, p.y - grip.current.y); }}
          onPointerUp={() => { grip.current = null; }} onPointerCancel={() => { grip.current = null; }}
          className="absolute cursor-grab touch-none active:cursor-grabbing" style={at({ ...place, ...size })}>
          <Stamp type={place.type} />
        </button>
        {/* On top of the stamp, as ink is, and out of the way of the pointer. */}
        <svg aria-hidden viewBox="0 0 230 80" preserveAspectRatio="none" className="pointer-events-none absolute text-[#20358c]" style={at(SIGNATURE)}>
          <path d="M4 52C18 8 30 4 32 34S40 74 54 40 66 14 70 42 82 66 94 38s14-18 18 4 14 18 24-4 14-14 18 4 16 12 26-6 20-8 46-10M10 68C70 62 150 56 224 50" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
        </svg>
      </div>

      <div className="space-y-6">
        <fieldset>
          <legend className="font-semibold">Jenis meterai</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {(Object.keys(STAMP) as StampType[]).map((type) => (
              <label key={type} className={cn("cursor-pointer rounded-md border-2 px-4 py-2 font-medium has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-print", place.type === type ? "border-print bg-print-soft" : "border-line")}>
                <input type="radio" name="stamp" className="sr-only" checked={place.type === type} onChange={() => change(type)} />{NAMES[type]}
              </label>
            ))}
          </div>
        </fieldset>
        <p className="max-w-prose">{place.type === "electronic"
          ? "Tanda tangani suratnya dulu, baru bubuhkan e-Meterai di sebelah kirinya. Setelah itu berkasnya jangan diedit atau dikompres, karena sertifikat digitalnya bisa rusak."
          : "Tempelkan meterainya dulu, lalu tanda tangan sampai mengenai sebagian meterai. Pindai suratnya setelah tinta kering."}</p>
        <div id="stamp-result" aria-live="polite" className={cn("rounded-md px-4 py-3 text-lg leading-snug", untouched ? "bg-ground" : result.ok ? "bg-ok-soft text-[#0f5232]" : "bg-danger-soft text-danger")}>
          {untouched ? "Geser meterai ke tempat yang benar. Kamu juga bisa memilihnya lalu menekan tombol panah." : result.message}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={save} disabled={pending || untouched} variant={message.success ? "outline" : "default"}>{pending ? "Menyimpan" : "Simpan posisi"}</Button>
          <Button asChild variant={message.success ? "default" : "outline"}><Link href="?langkah=hasil">Lanjut ke pemeriksaan</Link></Button>
        </div>
        <FormMessage tone={message.error ? "error" : "success"}>{message.error ?? message.success}</FormMessage>
        <p className="max-w-prose text-sm text-muted">Gambar meterai di sini hanya tiruan untuk latihan. Beli e-Meterai asli dari penjual resmi, karena SSCASN memeriksa keasliannya.</p>
      </div>
    </div>
  );
}

/** Two plain stand-ins. They show size and kind, and copy nothing of a real duty stamp. */
function Stamp({ type }: { type: StampType }) {
  if (type === "paper") {
    return (
      <span className="grid size-full place-items-center border-2 border-dashed border-[#a8455d] bg-[#f6dfe5] text-center leading-tight font-bold text-[#8a2f46]" style={{ fontSize: "1.9cqw" }}>
        <span>METERAI<br />TEMPEL<br />latihan</span>
      </span>
    );
  }
  return (
    <span className="flex size-full flex-col items-center justify-between border-2 border-[#2b5c8f] bg-[#ebf3fa] p-[4%] font-bold text-[#2b5c8f]" style={{ fontSize: "1.6cqw", lineHeight: 1.1 }}>
      e-METERAI
      <svg viewBox="0 0 11 11" className="w-[62%]" aria-hidden>{Array.from({ length: 121 }, (_, i) => ((i * 7 + Math.floor(i / 11) * 5) % 13 < 6 ? <rect key={i} x={i % 11} y={Math.floor(i / 11)} width="1" height="1" fill="#22303f" /> : null))}</svg>
      latihan
    </span>
  );
}
