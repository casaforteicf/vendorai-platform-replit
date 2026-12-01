import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Navegação "voltar / avançar" global do app.
 *
 * O navegador não expõe "existe tela à frente?", então mantemos uma pilha de
 * rotas por sessão (`sessionStorage`) com um ponteiro:
 *   - navegar para uma rota nova → entra no topo da pilha (avançar é descartado);
 *   - rota igual à anterior da pilha → voltamos (clique em Voltar ou Alt+←);
 *   - rota igual à seguinte → avançamos (clique em Avançar ou Alt+→).
 * Como o ponteiro é recalculado comparando a rota, funciona igual para os
 * botões do app e para o botão nativo do navegador.
 */

const STORAGE_KEY = "vendorai:nav-history";
const MAX_STACK = 60;

type NavState = { stack: string[]; pos: number };

function currentPath(): string {
  if (typeof window === "undefined") return "/";
  return `${window.location.pathname}${window.location.search}`;
}

function readState(): NavState | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as NavState;
    if (!Array.isArray(parsed?.stack) || typeof parsed?.pos !== "number") return null;
    if (!parsed.stack.length) return null;
    return {
      stack: parsed.stack.filter((item) => typeof item === "string").slice(-MAX_STACK),
      pos: Math.max(0, Math.min(parsed.pos, parsed.stack.length - 1)),
    };
  } catch {
    return null;
  }
}

function writeState(state: NavState) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* modo privado / storage cheio: segue só com o estado em memória */
  }
}

function initialState(): NavState {
  const path = currentPath();
  const saved = readState();
  if (!saved) return { stack: [path], pos: 0 };
  if (saved.stack[saved.pos] === path) return saved;
  const stack = [...saved.stack.slice(0, saved.pos + 1), path].slice(-MAX_STACK);
  return { stack, pos: stack.length - 1 };
}

export function HistoryNav({
  className,
  compact = false,
  tone = "default",
}: {
  className?: string;
  compact?: boolean;
  /** "onDark" para barras escuras (ARQDOR), onde o texto claro é o padrão. */
  tone?: "default" | "onDark";
}) {
  const [location, setLocation] = useLocation();
  const [state, setState] = useState<NavState>(initialState);

  useEffect(() => {
    setState((prev) => {
      if (prev.stack[prev.pos] === location) return prev;

      const backIndex = prev.pos - 1;
      const forwardIndex = prev.pos + 1;

      let next: NavState;
      if (backIndex >= 0 && prev.stack[backIndex] === location) {
        next = { ...prev, pos: backIndex };
      } else if (forwardIndex < prev.stack.length && prev.stack[forwardIndex] === location) {
        next = { ...prev, pos: forwardIndex };
      } else {
        const stack = [...prev.stack.slice(0, prev.pos + 1), location].slice(-MAX_STACK);
        next = { stack, pos: stack.length - 1 };
      }

      writeState(next);
      return next;
    });
  }, [location]);

  const canBack = state.pos > 0;
  const canForward = state.pos < state.stack.length - 1;

  const go = useCallback(
    (delta: number) => {
      const target = state.stack[state.pos + delta];
      if (!target) return;
      setLocation(target);
    },
    [setLocation, state],
  );

  const size = compact ? "h-9 w-9" : "h-8 w-8";
  const look =
    tone === "onDark"
      ? "rounded-full text-white/85 hover:bg-white/10 hover:text-white disabled:opacity-35 disabled:hover:bg-transparent"
      : "rounded-full text-foreground/80 hover:bg-muted hover:text-foreground disabled:opacity-35 disabled:hover:bg-transparent";
  const icon = compact ? "h-[18px] w-[18px]" : "h-4 w-4";

  const buttons = useMemo(
    () => (
      <>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn(size, look)}
          onClick={() => go(-1)}
          disabled={!canBack}
          aria-label="Voltar para a tela anterior"
          title="Voltar (Alt + ←)"
          data-testid="nav-back"
        >
          <ArrowLeft className={icon} />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn(size, look)}
          onClick={() => go(1)}
          disabled={!canForward}
          aria-label="Avançar para a próxima tela"
          title="Avançar (Alt + →)"
          data-testid="nav-forward"
        >
          <ArrowRight className={icon} />
        </Button>
      </>
    ),
    [canBack, canForward, go, icon, look, size],
  );

  return (
    <nav
      aria-label="Navegação entre telas"
      className={cn("flex items-center gap-0.5", className)}
    >
      {buttons}
    </nav>
  );
}
