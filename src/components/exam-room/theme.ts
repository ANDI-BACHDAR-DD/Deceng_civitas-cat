import { useSyncExternalStore } from "react";

export type Theme = "classic" | "focus";
const KEY = "civitas:exam-theme";
const listeners = new Set<() => void>();
let chosen: Theme | null = null;

function read(): Theme {
  if (chosen) return chosen;
  try {
    return localStorage.getItem(KEY) === "focus" ? "focus" : "classic";
  } catch {
    return "classic";
  }
}

export function setTheme(theme: Theme) {
  chosen = theme;
  try {
    localStorage.setItem(KEY, theme);
  } catch { /* Storage is off. The choice lasts until the page closes. */ }
  for (const listener of listeners) listener();
}

export const useTheme = () => useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, read, () => "classic" as const);
