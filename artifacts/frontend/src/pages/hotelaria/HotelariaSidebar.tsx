import { Link, useLocation } from "wouter";
import { DESTINOS } from "./RestaurantModulesNav";

const AREAS_HOTEL = [
  { nome: "Visão geral", href: "/hotelaria", icone: "⌂" },
  { nome: "Hospedagem", href: "/hotelaria/hospedagem", icone: "▣" },
  { nome: "Diárias", href: "/hotelaria/diarias", icone: "◷" },
  { nome: "Restaurante", href: "/hotelaria/restaurante", icone: "♨" },
  { nome: "Escalas", href: "/hotelaria/escalas", icone: "▦" },
  { nome: "Manutenção", href: "/hotelaria/manutencao", icone: "⚙" },
];

function ativo(href: string, location: string) {
  return href === "/hotelaria"
    ? location === href
    : location === href || location.startsWith(`${href}/`) || (href === "/hotelaria/restaurante" && ["/hotelaria/ab", "/hotelaria/receitas", "/hotelaria/planejamento"].some((prefix) => location === prefix || location.startsWith(`${prefix}/`)));
}

function rotaAtual(location: string) {
  return DESTINOS.flatMap((destino) => destino.itens)
    .map((item) => {
      const rotas = [item.href, ...(item.alias ?? [])];
      const rota = rotas
        .filter((path) => location === path || location.startsWith(`${path}/`))
        .sort((a, b) => b.length - a.length)[0];
      return { item, tamanho: rota?.length ?? -1 };
    })
    .filter((registro) => registro.tamanho >= 0)
    .sort((a, b) => b.tamanho - a.tamanho)[0]?.item;
}

/** Navegação comum da Hotelaria, com acesso ao fluxo completo de A&B. */
export default function HotelariaSidebar({ desktopOnly = false, mobileOnly = false }: { desktopOnly?: boolean; mobileOnly?: boolean } = {}) {
  const [location] = useLocation();
  const itemAtual = rotaAtual(location);
  const restauranteAtivo = ["/hotelaria/restaurante", "/hotelaria/ab", "/hotelaria/receitas", "/hotelaria/planejamento"].some((prefix) => location === prefix || location.startsWith(`${prefix}/`));

  return (
    <>
      {!mobileOnly && <aside className="sticky top-0 hidden h-screen max-h-screen w-full self-start overflow-y-auto rounded-none bg-[#183b35] px-3 py-5 text-[#dce9e3] shadow-none lg:block">
        <Link href="/hotelaria" className="mb-3 flex items-center gap-3 border-b border-white/15 px-2 pb-4 pt-2">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#dcefe5] text-sm font-extrabold text-[#176b58]">AJ</span>
          <span><strong className="block text-sm text-white">AJ THERMAS IRAÍ</strong><small className="text-[11px] text-[#a9c0b6]">Gestão hoteleira</small></span>
        </Link>
        <div className="mb-3 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5">
          <small className="block text-[10px] uppercase tracking-[.09em] text-[#a9c0b6]">Unidade ativa</small>
          <b className="mt-1 block text-xs text-white">Hotel &amp; Resort · Iraí/RS</b>
        </div>
        <nav aria-label="Setores da Hotelaria" className="space-y-1">
          <p className="px-2 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[.12em] text-[#91ada1]">Hotel</p>
          {AREAS_HOTEL.map((area) => (
            <Link key={area.href} href={area.href} aria-current={ativo(area.href, location) ? "page" : undefined}
              className={`flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm transition-colors ${ativo(area.href, location) ? "bg-white/15 font-semibold text-white shadow-[inset_3px_0_#88c4a5]" : "text-[#cfddd6] hover:bg-white/10 hover:text-white"}`}>
              <span aria-hidden="true" className="w-4 text-center text-base">{area.icone}</span>{area.nome}
            </Link>
          ))}
        </nav>
        {restauranteAtivo ? (
          <div className="mt-4 border-t border-white/15 pt-3">
            <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[.12em] text-[#91ada1]">Restaurante · A&amp;B</p>
            <nav aria-label="Navegação do Restaurante" className="space-y-3">
              {DESTINOS.map((destino) => (
                <section key={destino.nome}>
                  <p className="px-2 pb-1 text-[10px] font-medium text-[#a9c0b6]">{destino.nome}</p>
                  <ul className="space-y-0.5">
                    {destino.itens.map((item) => {
                      const selecionado = itemAtual === item;
                      return <li key={item.href}><Link href={item.href} title={item.descricao} aria-current={selecionado ? "page" : undefined}
                        className={`block rounded-md px-3 py-1.5 text-xs transition-colors ${selecionado ? "bg-white/15 font-semibold text-white" : "text-[#cfddd6] hover:bg-white/10 hover:text-white"}`}>{item.nome}</Link></li>;
                    })}
                  </ul>
                </section>
              ))}
            </nav>
          </div>
        ) : null}
        <div className="mt-5 border-t border-white/15 px-2 pt-3 text-[11px] leading-5 text-[#a9c0b6]">Ajuda operacional · Vendi IA</div>
      </aside>}
      {!desktopOnly && <div className="lg:hidden">
        <nav aria-label="Atalhos da Hotelaria" className="-mx-1 flex gap-1 overflow-x-auto rounded-xl border bg-card p-1.5">
          {AREAS_HOTEL.map((area) => <Link key={area.href} href={area.href} aria-current={ativo(area.href, location) ? "page" : undefined}
            className={`shrink-0 rounded-lg px-3 py-2 text-xs font-medium ${ativo(area.href, location) ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}>{area.nome}</Link>)}
        </nav>
        {restauranteAtivo ? (
          <details className="relative mt-2">
            <summary className="cursor-pointer rounded-lg px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-muted">Menu do Restaurante</summary>
            <div className="mt-2 max-h-[65vh] overflow-y-auto rounded-xl border bg-card p-3 shadow-xl">
              {DESTINOS.map((destino) => <section key={destino.nome} className="mb-3 last:mb-0">
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{destino.nome}</p>
                <div className="flex flex-wrap gap-1">{destino.itens.map((item) => <Link key={item.href} href={item.href} className="rounded-md px-2 py-1.5 text-xs hover:bg-muted">{item.nome}</Link>)}</div>
              </section>)}
            </div>
          </details>
        ) : null}
      </div>}
    </>
  );
}
