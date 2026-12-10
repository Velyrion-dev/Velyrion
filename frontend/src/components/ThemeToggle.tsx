"use client";
import { useState, useEffect } from "react";
import { Sun, Moon } from "lucide-react";

export default function ThemeToggle() {
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    const applyFromStorage = () => {
      const saved = localStorage.getItem("velyrion_theme");
      const resolved = saved === "light"
        ? "light"
        : saved === "system" && window.matchMedia("(prefers-color-scheme: light)").matches
        ? "light"
        : "dark";
      setTheme(resolved);
      document.documentElement.setAttribute("data-theme", resolved);
    };
    applyFromStorage();

    const onThemeSync = () => applyFromStorage();
    window.addEventListener("velyrion-theme-change", onThemeSync);
    window.addEventListener("storage", onThemeSync);
    return () => {
      window.removeEventListener("velyrion-theme-change", onThemeSync);
      window.removeEventListener("storage", onThemeSync);
    };
  }, []);

  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    localStorage.setItem("velyrion_theme", next);
    document.documentElement.setAttribute("data-theme", next);
    window.dispatchEvent(new Event("velyrion-theme-change"));
  };

  // Avoid hydration mismatch
  if (!mounted) return null;

  return (
    <button className="theme-toggle" onClick={toggle} aria-label="Toggle theme">
      <span style={{ display: "inline-flex", alignItems: "center" }}>
        {theme === "dark" ? <Sun style={{ width: 14, height: 14 }} /> : <Moon style={{ width: 14, height: 14 }} />}
      </span>
      {theme === "dark" ? "Light Mode" : "Dark Mode"}
    </button>
  );
}
