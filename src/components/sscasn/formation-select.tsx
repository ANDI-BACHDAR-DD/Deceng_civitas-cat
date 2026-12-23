"use client";

import { Select } from "@/components/ui/field";

export type FormationChoice = { id: string; agencyName: string; positionTitle: string; placementRegion: string };

export const FormationSelect = ({ formations, value, onChange, ...props }: { formations: FormationChoice[]; value: string; onChange: (id: string) => void; id: string; name: string }) => (
  <Select value={value} onChange={(e) => onChange(e.target.value)} {...props}>
    <option value="" disabled>Pilih formasi</option>
    {[...Map.groupBy(formations, (f) => f.positionTitle)].map(([position, group]) => (
      <optgroup key={position} label={position}>{group.map((f) => <option key={f.id} value={f.id}>{f.agencyName}, {f.placementRegion}</option>)}</optgroup>
    ))}
  </Select>
);
