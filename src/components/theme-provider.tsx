"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

type Theme = "system" | "light" | "dark";

interface ThemeContextValue {
  theme: Theme;
  setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextValue>({ theme: "system", setTheme: () => {} });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>("system");

  useEffect(() => {
    const stored = window.localStorage.getItem("theme") as Theme | null;
    if (stored) setThemeState(stored);
  }, []);

  useEffect(() => {
    if (theme === "system") {
      document.documentElement.removeAttribute("data-theme");
    } else {
      document.documentElement.setAttribute("data-theme", theme);
    }
    window.localStorage.setItem("theme", theme);
  }, [theme]);

  // Tailwind's `dark:` variant and the full dark color palette in
  // globals.css both key off a `.dark` class on <html> (not the `data-theme`
  // attribute above, which only drives the minimal background/foreground
  // media-query fallback) — jsdom has no matchMedia, hence the guard.
  useEffect(() => {
    const root = document.documentElement;
    if (typeof window.matchMedia !== "function") {
      root.classList.toggle("dark", theme === "dark");
      return;
    }

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const applyDarkClass = () => {
      root.classList.toggle("dark", theme === "dark" || (theme === "system" && media.matches));
    };

    applyDarkClass();
    if (theme === "system") {
      media.addEventListener("change", applyDarkClass);
      return () => media.removeEventListener("change", applyDarkClass);
    }
  }, [theme]);

  return <ThemeContext.Provider value={{ theme, setTheme: setThemeState }}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
