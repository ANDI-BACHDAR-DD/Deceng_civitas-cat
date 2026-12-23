"use client";

import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer, Tooltip } from "recharts";

type Point = { topic: string; now: number; before?: number };
const [NOW, BEFORE] = ["var(--color-print)", "#b86e00"];

/** Long topic names on two lines, turned away from the chart. */
function Name({ x = 0, y = 0, cy = 0, textAnchor, payload }: { cy?: number | string; x?: number | string; y?: number | string; textAnchor?: "start" | "middle" | "end" | "inherit"; payload?: { value: string } }) {
  const words = payload?.value.split(" ") ?? [];
  const lines = words.length > 1 ? [words[0], words.slice(1).join(" ")] : words;
  // Straight above or below the chart, a second line would run into the shape.
  const start = lines.length === 1 ? 0.35 : textAnchor !== "middle" ? -0.2 : Number(y) < Number(cy) ? -0.9 : 0.75;
  return <text x={x} y={y} textAnchor={textAnchor} fontSize={13} fill="var(--color-ink)">{lines.map((line, i) => <tspan key={i} x={x} dy={`${i === 0 ? start : 1.15}em`}>{line}</tspan>)}</text>;
}

function Card({ active, payload }: { active?: boolean; payload?: readonly { payload?: Point }[] }) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className="rounded-md border bg-paper px-3 py-2 text-sm shadow-sm">
      <p className="font-semibold">{point.topic}</p>
      <p className="num">Tryout ini {point.now}%</p>
      {point.before !== undefined && <p className="num">Sebelumnya {point.before}%</p>}
    </div>
  );
}

/** Share of the points per topic for one subtest. The table beside it has the same numbers. */
export function TopicRadar({ name, points }: { name: string; points: Point[] }) {
  const compared = points.some((p) => p.before !== undefined);
  return (
    <figure>
      <figcaption className="text-center font-semibold">{name}</figcaption>
      <div role="img" aria-label={`${name}: ${points.map((p) => `${p.topic} ${p.now}%`).join(", ")}`} className="h-72">
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: 288 }}>
          <RadarChart data={points} outerRadius="62%" accessibilityLayer={false}>
            <PolarGrid stroke="var(--color-line)" />
            <PolarAngleAxis dataKey="topic" tick={Name} />
            <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
            {compared && <Radar dataKey="before" stroke={BEFORE} strokeWidth={2} strokeDasharray="5 4" fill="none" isAnimationActive={false} />}
            <Radar dataKey="now" stroke={NOW} strokeWidth={2} fill={NOW} fillOpacity={0.18} dot={{ r: 4, fill: NOW, fillOpacity: 1, stroke: "var(--color-paper)", strokeWidth: 2 }} isAnimationActive={false} />
            <Tooltip content={Card} />
          </RadarChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

export const RadarLegend = () => (
  <ul className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
    {[[NOW, "Tryout ini", undefined], [BEFORE, "Tryout sebelumnya", "5 4"]].map(([color, text, dash]) => (
      <li key={text} className="flex items-center gap-2"><svg viewBox="0 0 28 4" className="w-7" aria-hidden><line x1="0" y1="2" x2="28" y2="2" stroke={color} strokeWidth="2.5" strokeDasharray={dash} /></svg>{text}</li>
    ))}
  </ul>
);
