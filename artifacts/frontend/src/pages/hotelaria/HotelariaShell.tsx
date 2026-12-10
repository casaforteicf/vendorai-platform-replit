import type { CSSProperties, ElementType, FormEvent, ReactNode } from "react";
import { useState } from "react";
import { Link, useLocation } from "wouter";
import { Bell, Search } from "lucide-react";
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
  const { user } = useAuth();
  const nome = user?.name?.trim() || "Equipe do hotel";
  const iniciais = nome.split(/\s+/).slice(0, 2).map((parte) => parte[0]).join("").toUpperCase();
  const destinos = [...TELAS_HOTEL, ...DESTINOS.flatMap((destino) => destino.itens.map((item) => ({ href: item.href, nome: item.nome })))];

  const irParaBusca = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const termo = busca.trim().toLocaleLowerCase("pt-BR");
    if (!termo) return;
    const destino = destinos.find((item) => item.nome.toLocaleLowerCase("pt-BR").includes(termo));
    if (destino) {
      setLocation(destino.href);
      setBusca("");
    }
  };

  return (
    <HotelariaLayoutContext.Provider value>
      <div className="hotelaria-shell min-h-full w-full bg-[#f4f7f5] text-[#192a2a]" style={TEMA_HOTELARIA}>
        <div className="grid min-h-screen w-full min-w-0 lg:grid-cols-[248px_minmax(0,1fr)]">
          <div className="hidden min-w-0 lg:block"><HotelariaSidebar desktopOnly /></div>
          <div className="min-w-0">
            <header className="sticky top-0 z-30 flex h-[68px] items-center justify-between gap-4 border-b border-[#e5ebe7] bg-white px-4 sm:px-6 lg:px-[34px]">
              <div className="min-w-0 truncate text-xs text-[#71807d]">
                Hotelaria <span className="px-1">/</span><b className="font-semibold text-[#192a2a]">{tituloDaTela(location)}</b>
              </div>
              <div className="flex shrink-0 items-center gap-3 sm:gap-4">
                <form onSubmit={irParaBusca} className="relative hidden md:block">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9aa6a2]" />
                  <input value={busca} onChange={(event) => setBusca(event.target.value)} aria-label="Buscar tela ou operação do hotel" placeholder="Buscar tela ou operação…" className="h-9 w-[220px] rounded-lg border border-[#e5ebe7] bg-[#fafcfb] pl-9 pr-3 text-xs outline-none focus:border-[#8fbea4] focus:ring-2 focus:ring-[#e7f3ed]" />
                </form>
                <Link href="/hotelaria/restaurante/alertas" aria-label="Alertas operacionais" title="Alertas operacionais" className="grid h-[34px] w-[34px] place-items-center rounded-full border border-[#e5ebe7] bg-white text-[#5e706a] hover:bg-[#f4f7f5]">
                  <Bell className="h-4 w-4" />
                </Link>
                <div className="flex min-w-0 items-center gap-2" title={nome}>
                  <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#e7f3ed] text-[11px] font-bold text-[#176b58]">{iniciais}</div>
                  <span className="hidden max-w-32 truncate text-xs font-semibold text-[#192a2a] sm:block">{nome}</span>
                </div>
              </div>
            </header>
            <div className="px-3 pt-3 lg:hidden"><HotelariaSidebar mobileOnly /></div>
            <div className="mx-auto w-full min-w-0 max-w-[1480px] px-3 sm:px-3 lg:px-[34px]">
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