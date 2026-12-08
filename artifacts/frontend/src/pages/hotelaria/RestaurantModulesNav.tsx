import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";

/**
 * Navegação do Restaurante A&B.
 *
 * Estrutura por FINALIDADE (Gestão, Planejamento, Cadastros, Suprimentos,
 * Controle, Configurações), como aprovado na missão. Um único menu agrupado
 * substitui a duplicidade entre menu lateral e superior: cada item aparece em
 * um lugar só.
 *
 * Rotas antigas continuam válidas por `alias` — nenhum link salvo quebra.
 */

type Item = {
  href: string;
  nome: string;
  descricao: string;
  alias?: string[];
};

type Grupo = { nome: string; itens: Item[] };

const GRUPOS: Grupo[] = [
  {
    nome: "Gestão",
    itens: [
      { href: "/hotelaria/restaurante/calendario", nome: "Operação do dia", descricao: "Calendário, refeições e eventos da data" },
      { href: "/hotelaria/restaurante", nome: "Serviços de hoje", descricao: "Público, base de produção e indicadores do dia" },
      { href: "/hotelaria/restaurante/alertas", nome: "Central de alertas", descricao: "Riscos e pendências" },
      { href: "/hotelaria/restaurante/recomendacoes", nome: "Recomendações do Vendi", descricao: "Ações priorizadas" },
    ],
  },
  {
    nome: "Planejamento",
    itens: [
      { href: "/hotelaria/restaurante/ocupacao", nome: "Ocupação", descricao: "Hóspedes e movimentação" },
      { href: "/hotelaria/restaurante/ocupacao/importar-imagem", nome: "Importar ocupação (imagem)", descricao: "Foto/print com revisão", alias: ["/hotelaria/ab/ocupacao/importar-imagem"] },
      { href: "/hotelaria/restaurante/demanda", nome: "Previsão de demanda", descricao: "Adesão e equivalentes" },
      { href: "/hotelaria/restaurante/planejamento-mensal", nome: "Planejamento mensal", descricao: "Hóspedes, briefing e compras", alias: ["/hotelaria/ab/planejamento-mensal"] },
      { href: "/hotelaria/restaurante/planejamento", nome: "Planejamento integrado", descricao: "Hóspedes, necessidade e compra do período", alias: ["/hotelaria/ab/planejamento"] },
      { href: "/hotelaria/restaurante/cardapios", nome: "Cardápios", descricao: "Menu por data e serviço", alias: ["/hotelaria/ab/cardapios"] },
      { href: "/hotelaria/restaurante/cardapios-modelos", nome: "Modelos de cardápio", descricao: "Grade semanal", alias: ["/hotelaria/ab/cardapios-modelos"] },
      { href: "/hotelaria/restaurante/cardapios-matriz", nome: "Matriz semanal importada", descricao: "Documento original e fichas", alias: ["/hotelaria/ab/cardapios-matriz"] },
      { href: "/hotelaria/restaurante/briffing", nome: "Briefing do dia", descricao: "Separação e pendências por serviço", alias: ["/hotelaria/ab/briffing"] },
      { href: "/hotelaria/restaurante/producao", nome: "Programação de produção", descricao: "Ordens, lotes e conflitos" },
      { href: "/hotelaria/restaurante/escalas", nome: "Escalas e equipe", descricao: "Extras e produtividade" },
    ],
  },
  {
    nome: "Cadastros",
    itens: [
      { href: "/hotelaria/restaurante/receitas", nome: "Fichas técnicas", descricao: "Receitas e rendimento", alias: ["/hotelaria/ab/fichas-tecnicas"] },
      { href: "/hotelaria/restaurante/receitas/importar", nome: "Importar receita (PDF)", descricao: "Leitura e interpretação", alias: ["/hotelaria/ab/receitas/importar"] },
      { href: "/hotelaria/restaurante/catalogo", nome: "Catálogo das 37 receitas", descricao: "Documentos 04–40" },
      { href: "/hotelaria/restaurante/ingredientes", nome: "Ingredientes", descricao: "Insumos e preços" },
      { href: "/hotelaria/restaurante/equipamentos", nome: "Equipamentos", descricao: "Capacidade e programas" },
    ],
  },
  {
    nome: "Suprimentos",
    itens: [
      { href: "/hotelaria/restaurante/estoque", nome: "Estoque e posições", descricao: "Saldos, lotes e valor" },
      { href: "/hotelaria/restaurante/transferencias", nome: "Transferências", descricao: "Movimento entre posições" },
      { href: "/hotelaria/restaurante/inventarios", nome: "Inventários", descricao: "Contagem cega e ajustes" },
      { href: "/hotelaria/restaurante/requisicao", nome: "Requisições", descricao: "Saída para produção", alias: ["/hotelaria/ab/requisicao"] },
      { href: "/hotelaria/restaurante/compras", nome: "Compras", descricao: "Ordens e aprovação", alias: ["/hotelaria/ab/ordens-compra"] },
      { href: "/hotelaria/restaurante/cotacoes", nome: "Cotações", descricao: "Fornecedores", alias: ["/hotelaria/ab/cotacoes"] },
      { href: "/hotelaria/restaurante/recebimento", nome: "Recebimentos", descricao: "Lotes e conferência", alias: ["/hotelaria/ab/recebimento"] },
      { href: "/hotelaria/restaurante/mapeamento", nome: "Mapeamento produto/insumo", descricao: "Integração de catálogos", alias: ["/hotelaria/ab/mapeamento"] },
    ],
  },
  {
    nome: "Controle",
    itens: [
      { href: "/hotelaria/restaurante/consumo", nome: "Consumo", descricao: "Saídas de produção" },
      { href: "/hotelaria/restaurante/sobras", nome: "Sobras", descricao: "Registro e destinação", alias: ["/hotelaria/ab/sobras"] },
      { href: "/hotelaria/restaurante/desperdicios", nome: "Desperdícios", descricao: "Indicadores e metas" },
      { href: "/hotelaria/restaurante/revisao-demanda", nome: "Revisão de demanda", descricao: "Sobras → ajuste", alias: ["/hotelaria/ab/revisao-demanda"] },
      { href: "/hotelaria/restaurante/qualidade", nome: "Qualidade", descricao: "Aprovação sanitária" },
      { href: "/hotelaria/restaurante/cmv", nome: "CMV", descricao: "Real, projetado e meta" },
      { href: "/hotelaria/restaurante/custos", nome: "Custos", descricao: "Despesas operacionais" },
      { href: "/hotelaria/restaurante/lucratividade", nome: "Lucratividade", descricao: "Resultado e margem" },
    ],
  },
  {
    nome: "Configurações",
    itens: [
      { href: "/hotelaria/restaurante/configuracoes", nome: "Parâmetros e metas", descricao: "Adesão, gramatura, CMV" },
      { href: "/hotelaria/restaurante/servicos", nome: "Serviços e horários", descricao: "Renomear e horários", alias: ["/hotelaria/ab/servicos"] },
      { href: "/hotelaria/restaurante/permissoes", nome: "Permissões", descricao: "Perfis e acesso" },
      { href: "/hotelaria/restaurante/cargos", nome: "Cargos de A&B", descricao: "Funções operacionais", alias: ["/hotelaria/ab/cargos"] },
      { href: "/hotelaria/restaurante/equipe", nome: "Equipe", descricao: "Colaboradores e funções", alias: ["/hotelaria/ab/equipe"] },
    ],
  },
];

const TODOS = GRUPOS.flatMap((grupo) => grupo.itens);

function correspondeExato(item: Item, local: string): boolean {
  return local === item.href || Boolean(item.alias?.includes(local));
}

function ativo(item: Item, local: string): boolean {
  if (correspondeExato(item, local)) return true;
  return local.startsWith(item.href + "/");
}

/**
 * Item atual da navegação.
 *
 * Caminho exato e alias vêm antes do prefixo, e entre prefixos vence o mais
 * específico (href mais longo). Sem isso, uma rota pai declarada antes na
 * lista capturava a filha — por exemplo, `/ocupacao` rotulava a página
 * `/ocupacao/importar-imagem` como "Ocupação" (achado H06 da auditoria).
 */
function itemAtual(itens: Item[], local: string): Item | undefined {
  const exatos = itens.filter((item) => correspondeExato(item, local));
  if (exatos.length > 0) return exatos[0];
  return itens
    .filter((item) => ativo(item, local))
    .sort((a, b) => b.href.length - a.href.length)[0];
}

export default function RestaurantModulesNav() {
  const [location] = useLocation();
  const [aberto, setAberto] = useState<string | null>(null);
  const navRef = useRef<HTMLDivElement>(null);
  const paginaAtual = itemAtual(TODOS, location);
  const grupoAtual = GRUPOS.find((grupo) => grupo.itens.some((item) => ativo(item, location)));

  // Fecha ao navegar, ao clicar fora e com Esc. Sem isso, dois <details>
  // podiam ficar abertos ao mesmo tempo e sobrepor o conteúdo.
  useEffect(() => setAberto(null), [location]);
  useEffect(() => {
    const aoClicar = (evento: PointerEvent) => {
      if (!navRef.current?.contains(evento.target as Node)) setAberto(null);
    };
    const aoTeclar = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") setAberto(null);
    };
    document.addEventListener("pointerdown", aoClicar);
    document.addEventListener("keydown", aoTeclar);
    return () => {
      document.removeEventListener("pointerdown", aoClicar);
      document.removeEventListener("keydown", aoTeclar);
    };
  }, []);

  return (
    <div ref={navRef} className="mb-4 w-full min-w-0 space-y-2">
      <nav aria-label="Navegação do restaurante" className="flex w-full flex-wrap items-center gap-2 rounded-xl border bg-card p-2">
        <Link href="/hotelaria" className="rounded-lg px-3 py-2 text-sm hover:bg-muted">← Hotelaria</Link>
        <Link
          href="/hotelaria/restaurante"
          aria-current={location === "/hotelaria/restaurante" ? "page" : undefined}
          className={`rounded-lg px-3 py-2 text-sm font-medium ${location === "/hotelaria/restaurante" ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}
        >
          Visão gerencial
        </Link>
        {GRUPOS.map((grupo) => {
          const temAtivo = grupo.itens.some((item) => ativo(item, location));
          const estaAberto = aberto === grupo.nome;
          return (
            <div key={grupo.nome} className="relative">
              <button
                type="button"
                aria-expanded={estaAberto}
                aria-haspopup="menu"
                aria-label={`Menu ${grupo.nome}`}
                onClick={() => setAberto((atual) => (atual === grupo.nome ? null : grupo.nome))}
                className={`rounded-lg px-3 py-2 text-sm font-medium ${temAtivo ? "bg-primary/10 text-primary" : "hover:bg-muted"}`}
              >
                {grupo.nome}
              </button>
              {estaAberto ? (
                <div
                  role="menu"
                  aria-label={grupo.nome}
                  className="absolute left-0 z-[100] mt-1 grid max-h-[70vh] w-72 max-w-[calc(100vw-2rem)] gap-1 overflow-y-auto rounded-lg border bg-popover p-2 text-popover-foreground shadow-2xl"
                >
                  {grupo.itens.map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      role="menuitem"
                      aria-current={paginaAtual?.href === item.href ? "page" : undefined}
                      onClick={() => setAberto(null)}
                      className={`rounded-md px-3 py-2 text-sm ${paginaAtual?.href === item.href ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`}
                    >
                      <span className="block font-medium">{item.nome}</span>
                      <span className={`block text-xs ${paginaAtual?.href === item.href ? "text-primary-foreground/80" : "text-muted-foreground"}`}>{item.descricao}</span>
                    </Link>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
      </nav>
      <nav aria-label="Você está em" className="flex flex-wrap items-center gap-1 px-1 py-1 text-xs text-muted-foreground">
        <Link href="/hotelaria" className="inline-flex min-h-6 items-center hover:underline">Hotelaria</Link>
        <span aria-hidden>/</span>
        <span>{grupoAtual?.nome ?? "Restaurante"}</span>
        {paginaAtual && (
          <>
            <span aria-hidden>/</span>
            <span className="font-medium text-foreground">{paginaAtual.nome}</span>
          </>
        )}
      </nav>
    </div>
  );
}
