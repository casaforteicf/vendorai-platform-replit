import type { ReactNode } from "react";
import RestaurantModulesNav from "@/pages/hotelaria/RestaurantModulesNav";

/**
 * Casca comum das telas novas de A&B: cabeçalho, navegação, estados de
 * carregamento/erro/aviso e conteúdo em largura total.
 *
 * Padrão único evita cada tela inventar seu jeito de mostrar falha — o que
 * esconde erro de API e faz o operador achar que "não tem dado".
 */
export function AbPage(props: {
  titulo: string;
  descricao: string;
  acoes?: ReactNode;
  erro?: string | null;
  aviso?: string | null;
  carregando?: boolean;
  children: ReactNode;
}) {
  return (
    <main className="w-full min-w-0 space-y-5 p-4 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Hotelaria · Restaurante</p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{props.titulo}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{props.descricao}</p>
        </div>
        {props.acoes ? <div className="flex flex-wrap gap-2">{props.acoes}</div> : null}
      </header>
      <RestaurantModulesNav />
      {props.carregando ? <p role="status" className="rounded-lg border p-3 text-sm text-muted-foreground">Carregando dados do hotel…</p> : null}
      {props.erro ? <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-800 dark:text-red-300">{props.erro}</p> : null}
      {props.aviso ? <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-800 dark:text-emerald-300">{props.aviso}</p> : null}
      {props.children}
    </main>
  );
}

export function Card(props: { titulo: string; descricao?: string; acoes?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">{props.titulo}</h2>
          {props.descricao ? <p className="mt-1 text-sm text-muted-foreground">{props.descricao}</p> : null}
        </div>
        {props.acoes}
      </div>
      <div className="mt-4">{props.children}</div>
    </section>
  );
}

export function Campo(props: {
  label: string;
  children: ReactNode;
  dica?: string;
  className?: string;
}) {
  return (
    <label className={`text-sm ${props.className ?? ""}`}>
      <span className="font-medium">{props.label}</span>
      <div className="mt-1">{props.children}</div>
      {props.dica ? <span className="mt-1 block text-xs text-muted-foreground">{props.dica}</span> : null}
    </label>
  );
}

export const inputClass = "w-full rounded-md border bg-background px-3 py-2 text-sm";
export const botaoClass = "rounded-md border px-3 py-2 text-sm hover:bg-muted disabled:opacity-50";
export const botaoPrimarioClass = "rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50";

export function TabelaVazia({ colunas, mensagem }: { colunas: number; mensagem: string }) {
  return (
    <tr>
      <td colSpan={colunas} className="p-4 text-center text-sm text-muted-foreground">{mensagem}</td>
    </tr>
  );
}
