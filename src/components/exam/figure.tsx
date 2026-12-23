import type { Figure, Shape } from "@/lib/bank/types";
import { cn } from "@/lib/utils";

const polygon = (sides: number, turn = -90) => Array.from({ length: sides }, (_, i) => {
  const angle = ((turn + (360 / sides) * i) * Math.PI) / 180;
  return `${(50 + 50 * Math.cos(angle)).toFixed(2)},${(50 + 50 * Math.sin(angle)).toFixed(2)}`;
}).join(" ");
const POLYGONS = { triangle: polygon(3), square: polygon(4, -135), pentagon: polygon(5), hexagon: polygon(6) };

function Mark({ t, x = 50, y = 50, s = 60, r = 0, solid = false }: Shape) {
  // Every shape is drawn in a 100 by 100 box and scaled, with a line width that does not scale along.
  const style = { fill: solid ? "currentColor" : "none", stroke: "currentColor", strokeWidth: 3, vectorEffect: "non-scaling-stroke" as const, strokeLinejoin: "round" as const, strokeLinecap: "round" as const };
  return (
    <g transform={`translate(${x} ${y}) rotate(${r}) scale(${s / 100}) translate(-50 -50)`}>
      {t === "circle" ? <circle cx="50" cy="50" r="50" {...style} />
        : t === "line" ? <line x1="0" y1="50" x2="100" y2="50" {...style} />
        : t === "arrow" ? <path d="M50 100V4M18 38L50 4L82 38" {...style} fill="none" />
        : <polygon points={POLYGONS[t]} {...style} />}
    </g>
  );
}

export const Drawing = ({ shapes, className }: { shapes: Shape[]; className?: string }) => (
  <svg viewBox="0 0 100 100" className={cn("size-16", className)} aria-hidden>{shapes.map((shape, i) => <Mark key={i} {...shape} />)}</svg>
);

const cell = "grid size-18 shrink-0 place-items-center rounded border border-[#7a919d] bg-paper sm:size-20";
const Cell = ({ shapes }: { shapes: Shape[] | null }) =>
  shapes ? <div className={cell}><Drawing shapes={shapes} /></div> : <div className={cn(cell, "border-dashed text-3xl font-bold text-print")}>?</div>;

/** The figure of a question. Its shapes are described in the options, so the picture itself is one labelled image. */
export function QuestionFigure({ figure, label = "Rangkaian gambar pada soal" }: { figure: Figure; label?: string }) {
  const { layout, cells } = figure;
  if (layout === "matrix") return <div role="img" aria-label={label} className="grid w-fit grid-cols-3 gap-1.5">{cells.map((c, i) => <Cell key={i} shapes={c} />)}</div>;
  if (layout === "analogy") {
    return (
      <div role="img" aria-label={label} className="flex flex-wrap items-center gap-x-6 gap-y-3">
        {[0, 2].map((i) => <div key={i} className="flex items-center gap-2"><Cell shapes={cells[i]!} /><span className="text-xl text-muted">:</span><Cell shapes={cells[i + 1]!} /></div>)}
      </div>
    );
  }
  return <div role="img" aria-label={label} className="flex flex-wrap gap-1.5">{cells.map((c, i) => <Cell key={i} shapes={c} />)}</div>;
}
