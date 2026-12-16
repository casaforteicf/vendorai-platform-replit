import type { CSSProperties, ElementType, FormEvent, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { Bell, ChevronDown, LogOut, Search } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { HotelariaLayoutContext } from "./HotelariaLayoutContext";
import HotelariaSidebar from "./HotelariaSidebar";
import { DESTINOS } from "./RestaurantModulesNav";

const TEMA_HOTELARIA = {
  "--background": "144 18% 97%",
  "--foreground": "168 25% 13%",
  "--card": "0 0% 100%",
  "--card-foreground": "168 25% 13%",
  "--card-border": "144 15% 91%",
  "--popover": "0 0% 100%",
  "--border": "144 15% 91%",
  "--input": "144 12% 86%",
  "--muted": "140 17% 95%",
  "--muted-foreground": "155 8% 47%",
  "--accent": "140 24% 94%",
  "--accent-foreground": "163 64% 25%",
  "--primary": "163 64% 25%",
  "--primary-foreground": "0 0% 100%",
  "--ring": "163 64% 25%",
  "--radius": "0.8rem",
} as CSSProperties;

const TELAS_HOTEL = [
  { href: "/hotelaria", nome: "Visão geral" },
  { href: "/hotelaria/hospedagem", nome: "Hospedagem" },
  { href: "/hotelaria/diarias", nome: "Diárias" },
  { href: "/hotelaria/manutencao", nome: "Manutenção" },
  { href: "/hotelaria/escalas", nome: "Escalas" },
];

function tituloDaTela(location: string) {
  const path = location.split("?")[0] ?? location;
  const restaurante = DESTINOS.flatMap((destino) => destino.itens)
    .map((item) => ({ item, rotas: [item.href, ...(item.alias ?? [])] }))
    .filter(({ rotas }) => rotas.some((rota) => path === rota || path.startsWith(`${rota}/`)))
    .sort((a, b) => Math.max(...b.rotas.map((rota) => rota.length)) - Math.max(...a.rotas.map((rota) => rota.length)))[0]?.item.nome;
  if (restaurante) return restaurante;
  return TELAS_HOTEL.find((item) => item.href === path)?.nome ?? "Central operacional";
}

export function HotelariaShell({ children }: { children: ReactNode }) {
  const [location, setLocation] = useLocation();
  const [busca, setBusca] = useState("");
  const [menuAberto, setMenuAberto] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const { user, logout } = useAuth();
  const nome = user?.name?.trim() || "Equipe do hotel";
  const iniciais = nome.split(/\s+/).slice(0, 2).map((parte) => parte[0]).join("").toUpperCase();
  const destinos = [
    ...TELAS_HOTEL.map((item) => ({ ...item, area: "Hotel", descricao: "Área da Hotelaria" })),
    ...DESTINOS.flatMap((destino) => destino.itens.map((item) => ({
      href: item.href,
      nome: item.nome,
      descricao: item.descricao ?? "",
      area: destino.nome,
    }))),
  ];
  const normalizarBusca = (valor: string) => valor.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
  const termoBusca = normalizarBusca(busca.trim());
  const resultadosBusca = termoBusca
    ? destinos.filter((item) => normalizarBusca(`${item.nome} ${item.descricao} ${item.area}`).includes(termoBusca)).slice(0, 8)
    : [];

  const selecionarDestino = (href: string) => {
    setLocation(href);
    setBusca("");
  };

  const irParaBusca = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (resultadosBusca[0]) selecionarDestino(resultadosBusca[0].href);
  };

  useEffect(() => {
    if (!menuAberto) return;
    const fecharPorClique = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuAberto(false);
    };
    const fecharPorTecla = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuAberto(false);
    };
    document.addEventListener("mousedown", fecharPorClique);
    document.addEventListener("keydown", fecharPorTecla);
    return () => {
      document.removeEventListener("mousedown", fecharPorClique);
      document.removeEventListener("keydown", fecharPorTecla);
    };
  }, [menuAberto]);

  return (
    <HotelariaLayoutContext.Provider value>
      <div className="hotelaria-shell min-h-full w-full bg-[#f4f7f5] text-[#192a2a]" style={TEMA_HOTELARIA}>
        <div className="grid min-h-screen w-full min-w-0 lg:grid-cols-[248px_minmax(0,1fr)] print:!block print:!min-h-0">
          <div className="hidden min-w-0 lg:block print:!hidden"><HotelariaSidebar desktopOnly /></div>
          <div className="min-w-0">
            <header className="print:!hidden sticky top-0 z-30 flex h-[68px] items-center justify-between gap-4 border-b border-[#e5ebe7] bg-white px-4 sm:px-6 lg:px-[34px]">
              <div className="min-w-0 truncate text-xs text-[#71807d]">
                Hotelaria <span className="px-1">/</span><b className="font-semibold text-[#192a2a]">{tituloDaTela(location)}</b>
              </div>
              <div className="flex shrink-0 items-center gap-3 sm:gap-4">
                <form onSubmit={irParaBusca} className="relative block">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9aa6a2]" />
                  <input
                    value={busca}
                    onChange={(event) => setBusca(event.target.value)}
                    aria-label="Filtrar telas e operações do hotel"
                    aria-expanded={Boolean(termoBusca)}
                    aria-controls="resultados-busca-hotelaria"
                    autoComplete="off"
                    placeholder="Filtrar telas ou funções…"
                    className="h-9 w-[150px] sm:w-[200px] md:w-[240px] rounded-lg border border-[#e5ebe7] bg-[#fafcfb] pl-9 pr-3 text-xs outline-none focus:border-[#8fbea4] focus:ring-2 focus:ring-[#e7f3ed]"
                  />
                  {termoBusca ? (
                    <div id="resultados-busca-hotelaria" role="listbox" className="absolute right-0 top-full z-50 mt-2 max-h-[70vh] w-[min(380px,90vw)] overflow-y-auto rounded-xl border border-[#e5ebe7] bg-white p-1.5 shadow-xl">
                      {resultadosBusca.length ? resultadosBusca.map((item) => (
                        <button
                          key={item.href}
                          type="button"
                          role="option"
                          aria-selected={false}
                          onClick={() => selecionarDestino(item.href)}
                          className="block w-full rounded-lg px-3 py-2 text-left hover:bg-[#f1f6f3] focus:bg-[#f1f6f3] focus:outline-none"
                        >
                          <span className="block text-sm font-medium text-[#192a2a]">{item.nome}</span>
                          <span className="block text-xs text-[#71807d]">{item.area}{item.descricao ? ` · ${item.descricao}` : ""}</span>
                        </button>
                      )) : <p role="status" className="px-3 py-3 text-sm text-[#71807d]">Nenhuma tela encontrada.</p>}
                    </div>
                  ) : null}
                </form>
                <Link href="/hotelaria/restaurante/alertas" aria-label="Alertas operacionais" title="Alertas operacionais" className="grid h-[34px] w-[34px] place-items-center rounded-full border border-[#e5ebe7] bg-white text-[#5e706a] hover:bg-[#f4f7f5]">
                  <Bell className="h-4 w-4" />
                </Link>
                <div ref={menuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setMenuAberto((aberto) => !aberto)}
                    aria-haspopup="menu"
                    aria-expanded={menuAberto}
                    aria-controls="menu-conta-hotelaria"
                    aria-label={`Menu da conta de ${nome}`}
                    title={nome}
                    className="flex min-w-0 select-none items-center gap-2 rounded-lg px-1.5 py-1 text-left transition hover:bg-[#f4f7f5] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8fbea4]"
                  >
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#e7f3ed] text-[11px] font-bold text-[#176b58]">{iniciais}</span>
                    <span className="hidden max-w-32 truncate text-xs font-semibold text-[#192a2a] sm:block">{nome}</span>
                    <ChevronDown className="hidden h-3.5 w-3.5 shrink-0 text-[#71807d] sm:block" aria-hidden="true" />
                  </button>
                  {menuAberto && (
                    <div id="menu-conta-hotelaria" role="menu" className="absolute right-0 top-full z-50 mt-2 w-60 rounded-xl border border-[#e5ebe7] bg-white p-1.5 shadow-xl">
                      <div className="border-b border-[#e5ebe7] px-3 py-2">
                        <p className="truncate text-sm font-semibold text-[#192a2a]">{nome}</p>
                        {user?.email && <p className="truncate text-xs text-[#71807d]">{user.email}</p>}
                      </div>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => { setMenuAberto(false); logout(); }}
                        className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#192a2a] transition hover:bg-[#f4f7f5] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#8fbea4]"
                      >
                        <LogOut className="h-4 w-4" aria-hidden="true" /> Sair
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </header>
            <div className="px-3 pt-3 lg:hidden print:!hidden"><HotelariaSidebar mobileOnly /></div>
            <div className="mx-auto w-full min-w-0 max-w-[1480px] px-2 sm:px-2 lg:px-[10px]">
              <div className="py-2 sm:py-3">{children}</div>
            </div>
          </div>
        </div>
      </div>
    </HotelariaLayoutContext.Provider>
  );
}

export function HotelariaPage({ component: Page }: { component: ElementType }) {
  return <HotelariaShell><Page /></HotelariaShell>;
}