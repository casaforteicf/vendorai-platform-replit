import { useEffect, useState } from "react";
import { Clock, Monitor, Moon, Sun } from "lucide-react";

type ThemeMode = "light" | "dark" | "system" | "clock";
const MODES: Array<{ key: ThemeMode; label: string; icon: typeof Sun }> = [
  { key: "light", label: "Claro", icon: Sun },
  { key: "dark", label: "Escuro", icon: Moon },
  { key: "system", label: "Sistema", icon: Monitor },
  { key: "clock", label: "Por horário", icon: Clock },
];

function resolved(mode: ThemeMode): "light" | "dark" {
  if (mode === "system") {
    return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }
  if (mode === "clock") {
    const hour = new Date().getHours();
    return hour >= 6 && hour < 18 ? "light" : "dark";
  }
  return mode;
}

function apply(mode: ThemeMode) {
  const theme = resolved(mode);
  document.documentElement.classList.toggle("dark", theme === "dark");
  document.documentElement.style.colorScheme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", theme === "dark" ? "#050b14" : "#f6f7f9");
}

export function ThemeSwitcher() {
  const [mode, setMode] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem("vendorai-theme");
      return saved === "light" || saved === "dark" || saved === "system" || saved === "clock" ? saved : "system";
    } catch {
      return "system";
    }
  });

  useEffect(() => {
    apply(mode);
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => { if (mode === "system") apply(mode); };
    media.addEventListener?.("change", onChange);
    const timer = mode === "clock" ? window.setInterval(() => apply(mode), 60_000) : null;
    return () => {
      media.removeEventListener?.("change", onChange);
      if (timer) window.clearInterval(timer);
    };
  }, [mode]);

  function choose(next: ThemeMode) {
    setMode(next);
    try { localStorage.setItem("vendorai-theme", next); } catch { /* ignora */ }
  }

  return (
    <div
      className="fixed bottom-4 right-4 z-[80] flex items-center gap-1 rounded-full border border-border bg-card/95 p-1 shadow-lg backdrop-blur print:hidden"
      role="group"
      aria-label="Tema da interface"
    >
      {MODES.map(({ key, label, icon: Icon }) => (
        <button
          key={key}
          type="button"
          title={label}
          aria-label={label}
          aria-pressed={mode === key}
          onClick={() => choose(key)}
          className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
            mode === key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"
          }`}
        >
          <Icon className="h-4 w-4" />
        </button>
      ))}
    </div>
  );
}
