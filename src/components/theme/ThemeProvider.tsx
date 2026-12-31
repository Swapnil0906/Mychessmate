"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { appearanceStorage } from "@/lib/storage";
import { defaults, type Preferences } from "@/lib/themes";

interface ThemeContextValue {
  preferences: Preferences;
  update: (changes: Partial<Preferences>) => void;
  saveFailed: boolean;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function useTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("ThemeProvider is missing");
  return value;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState(defaults);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    let active = true;
    appearanceStorage.load().then(value => {
      if (active) setPreferences(value);
    });
    return () => { active = false; };
  }, []);

  async function update(changes: Partial<Preferences>) {
    const next = { ...preferences, ...changes };
    Object.assign(document.documentElement.dataset, next);
    setPreferences(next);
    try {
      await appearanceStorage.save(next);
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    }
  }

  return (
    <ThemeContext.Provider value={{ preferences, update, saveFailed }}>
      {children}
    </ThemeContext.Provider>
  );
}
