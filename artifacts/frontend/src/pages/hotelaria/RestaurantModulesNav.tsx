import { Link, useLocation } from "wouter";

const LINKS = [
  { href: "/hotelaria/restaurante", name: "Visão geral" },
  { href: "/hotelaria/restaurante/receitas", name: "Receitas", aliases: ["/hotelaria/ab/fichas-tecnicas"] },
  { href: "/hotelaria/restaurante/ingredientes", name: "Ingredientes" },
  { href: "/hotelaria/restaurante/cardapios", name: "Cardápios", aliases: ["/hotelaria/ab/cardapios"] },
  { href: "/hotelaria/restaurante/briffing", name: "Briffing", aliases: ["/hotelaria/ab/briffing"] },
  { href: "/hotelaria/restaurante/importar", name: "Importar" },
  { href: "/hotelaria/restaurante/planejamento", name: "Planejamento", aliases: ["/hotelaria/planejamento"] },
  { href: "/hotelaria/restaurante/ocupacao", name: "Ocupação" },
  { href: "/hotelaria/restaurante/sobras", name: "Sobras", aliases: ["/hotelaria/ab/sobras"] },
  { href: "/hotelaria/restaurante/compras", name: "Compras", aliases: ["/hotelaria/ab/ordens-compra"] },
  { href: "/hotelaria/restaurante/cotacoes", name: "Cotações", aliases: ["/hotelaria/ab/cotacoes"] },
  { href: "/hotelaria/restaurante/recebimento", name: "Recebimento", aliases: ["/hotelaria/ab/recebimento"] },
  { href: "/hotelaria/restaurante/requisicao", name: "Requisição", aliases: ["/hotelaria/ab/requisicao"] },
  { href: "/hotelaria/restaurante/cmv", name: "CMV", aliases: ["/hotelaria/ab/cmv"] },
  { href: "/hotelaria/restaurante/mapeamento", name: "Mapeamento", aliases: ["/hotelaria/ab/mapeamento"] },
  { href: "/hotelaria/restaurante/cargos", name: "Cargos", aliases: ["/hotelaria/ab/cargos"] },
  { href: "/hotelaria/restaurante/custos", name: "Custos", aliases: ["/hotelaria/receitas"] },
] as const;

const GROUPS = [
  { name: "Planejamento", indices: [6,7,3,1,2,5] },
  { name: "Operação", indices: [4,15] },
  { name: "Suprimentos", indices: [9,10,11,12,14] },
  { name: "Controladoria", indices: [13,16,8] },
] as const;

export default function RestaurantModulesNav() {
  const [location] = useLocation();
  const active = (link: typeof LINKS[number]) => location === link.href || ("aliases" in link && link.aliases.some(alias => location === alias));
  return (
    <nav aria-label="Módulos do Restaurante" className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
      <Link href="/hotelaria" className="rounded-lg px-3 py-2 text-sm hover:bg-muted">← Hotelaria</Link>
      <Link href={LINKS[0].href} aria-current={active(LINKS[0]) ? "page" : undefined} className={`rounded-lg px-3 py-2 text-sm font-medium ${active(LINKS[0]) ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}>Visão gerencial</Link>
      {GROUPS.map(group => (
        <details key={group.name} className="relative group">
          <summary className={`cursor-pointer rounded-lg px-3 py-2 text-sm font-medium ${group.indices.some(i => active(LINKS[i])) ? "bg-primary/10 text-primary" : "hover:bg-muted"}`}>{group.name}</summary>
          <div className="absolute left-0 z-30 mt-1 grid min-w-48 gap-1 rounded-lg border bg-popover p-2 text-popover-foreground shadow-lg">
            {group.indices.map(i => {
              const link = LINKS[i];
              return <Link key={link.href} href={link.href} aria-current={active(link) ? "page" : undefined} className={`rounded-md px-3 py-2 text-sm ${active(link) ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`} onClick={event => event.currentTarget.closest("details")?.removeAttribute("open")}>{link.name}</Link>;
            })}
          </div>
        </details>
      ))}
    </nav>
  );
}
