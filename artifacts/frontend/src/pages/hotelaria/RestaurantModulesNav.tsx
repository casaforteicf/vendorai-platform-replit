import { Link, useLocation } from "wouter";
import { useContext, useState } from "react";
import { HotelariaLayoutContext } from "./HotelariaLayoutContext";

/**
 * Navegação do Restaurante (A&B) — shell de 7 DESTINOS com abas.
 *
 * Antes: 6 menus suspensos com 41 itens. O operador abria um menu, procurava e
 * clicava — e 11 telas usavam o menu da Hotelaria em vez deste, parecendo que
 * saíam do módulo.
 *
 * Agora: sete áreas no topo (Operação, Planejamento, Compras, Estoque, Custos,
 * Cadastros, Configurações) e, dentro da área, abas. Mesmo componente em todas
 * as telas do módulo.
 *
 * Rotas antigas continuam válidas por `alias` — nenhum link salvo quebra.
 */

type Item = {
  href: string;
  nome: string;
  descricao?: string;
  alias?: string[];
};

type Destino = { nome: string; itens: Item[] };

export const DESTINOS: Destino[] = [
  {
    nome: "Operação",
    itens: [
      { href: "/hotelaria/restaurante", nome: "Painel operacional", descricao: "Visão geral do restaurante" },
      { href: "/hotelaria/restaurante/calendario", nome: "Operação do dia", descricao: "Refeições, cardápios, briefings e impressão", alias: ["/hotelaria/restaurante/hoje", "/hotelaria/restaurante/briffing", "/hotelaria/ab/briffing", "/hotelaria/restaurante/cardapios", "/hotelaria/ab/cardapios"] },
      { href: "/hotelaria/restaurante/ocupacao", nome: "Ocupação", descricao: "Hóspedes por dia e serviço" },
      { href: "/hotelaria/restaurante/ocupacao/importar-imagem", nome: "Importar ocupação (imagem)", descricao: "Ler a ocupação a partir de uma imagem", alias: ["/hotelaria/ab/ocupacao/importar-imagem"] },
      { href: "/hotelaria/restaurante/alertas", nome: "Alertas", descricao: "Riscos e pendências" },
      { href: "/hotelaria/restaurante/recomendacoes", nome: "Recomendações", descricao: "Ações priorizadas" },
    ],
  },
  {
    nome: "Planejamento",
    itens: [
      { href: "/hotelaria/restaurante/cardapios-matriz", nome: "Matriz semanal", descricao: "Cardápio modelo por dia", alias: ["/hotelaria/ab/cardapios-matriz"] },
      { href: "/hotelaria/restaurante/demanda", nome: "Previsão de demanda", descricao: "Adesão e equivalentes" },
      { href: "/hotelaria/restaurante/planejamento-mensal", nome: "Planejamento mensal", descricao: "Gerar cardápios e briefings mensais; selecionar dias para compras", alias: ["/hotelaria/ab/planejamento-mensal"] },
      { href: "/hotelaria/restaurante/planejamento", nome: "Necessidades do período", descricao: "Calcular consumo, estoque e compras por intervalo e serviço", alias: ["/hotelaria/ab/planejamento"] },
    ],
  },
  {
    nome: "Compras",
    itens: [
      { href: "/hotelaria/restaurante/revisar-selecao", nome: "Revisar seleção", descricao: "Datas e refeições → compra" },
      { href: "/hotelaria/restaurante/cotacoes", nome: "Cotações", descricao: "Preço por fornecedor", alias: ["/hotelaria/ab/cotacoes"] },
      { href: "/hotelaria/restaurante/compras", nome: "Ordens de compra", descricao: "Revisão e aprovação", alias: ["/hotelaria/ab/ordens-compra"] },
      { href: "/hotelaria/restaurante/recebimento", nome: "Recebimentos", descricao: "Lotes e conferência", alias: ["/hotelaria/ab/recebimento"] },
      { href: "/hotelaria/restaurante/mapeamento", nome: "Mapeamento", descricao: "Produto do estoque → insumo", alias: ["/hotelaria/ab/mapeamento"] },
    ],
  },
  {
    nome: "Estoque",
    itens: [
      { href: "/hotelaria/restaurante/estoque", nome: "Saldos", descricao: "Posições, lotes e valor" },
      { href: "/hotelaria/restaurante/transferencias", nome: "Transferências", descricao: "Movimento entre posições" },
      { href: "/hotelaria/restaurante/inventarios", nome: "Inventários", descricao: "Contagem cega e ajustes" },
      { href: "/hotelaria/restaurante/requisicao", nome: "Requisições", descricao: "Saída para produção", alias: ["/hotelaria/ab/requisicao"] },
      { href: "/hotelaria/restaurante/consumo", nome: "Consumo", descricao: "Saídas de produção" },
    ],
  },
  {
    nome: "Custos",
    itens: [
      { href: "/hotelaria/restaurante/cmv", nome: "CMV", descricao: "Real, projetado e meta" },
      { href: "/hotelaria/restaurante/sobras", nome: "Sobras", descricao: "Registro e destinação", alias: ["/hotelaria/ab/sobras"] },
      { href: "/hotelaria/restaurante/desperdicios", nome: "Desperdícios", descricao: "Indicadores e metas" },
      { href: "/hotelaria/restaurante/qualidade", nome: "Qualidade", descricao: "Aprovação sanitária" },
      { href: "/hotelaria/restaurante/lucratividade", nome: "Lucratividade", descricao: "Resultado e margem" },
    ],
  },
  {
    nome: "Cadastros",
    itens: [
      { href: "/hotelaria/restaurante/receitas", nome: "Fichas técnicas", descricao: "Receitas e rendimento", alias: ["/hotelaria/ab/fichas-tecnicas"] },
      { href: "/hotelaria/restaurante/receitas/importar", nome: "Importar receita (PDF)", descricao: "Importar e revisar ficha técnica", alias: ["/hotelaria/ab/receitas/importar"] },
      { href: "/hotelaria/restaurante/ingredientes", nome: "Ingredientes", descricao: "Insumos e preços" },
      { href: "/hotelaria/restaurante/equipamentos", nome: "Equipamentos", descricao: "Capacidade e programas" },
      { href: "/hotelaria/restaurante/escalas", nome: "Escalas", descricao: "Equipe, extras e produtividade" },
      { href: "/hotelaria/restaurante/catalogo", nome: "Catálogo", descricao: "Receitas importadas e validação" },
    ],
  },
  {
    nome: "Configurações",
    itens: [
      { href: "/hotelaria/restaurante/configuracoes", nome: "Parâmetros", descricao: "Adesão, gramatura e CMV" },
      { href: "/hotelaria/restaurante/servicos", nome: "Serviços e horários", descricao: "Nome e janela de cada refeição", alias: ["/hotelaria/ab/servicos"] },
      { href: "/hotelaria/restaurante/permissoes", nome: "Permissões", descricao: "Quem acessa o módulo" },
      { href: "/hotelaria/restaurante/cargos", nome: "Cargos", descricao: "Funções operacionais", alias: ["/hotelaria/ab/cargos"] },
      { href: "/hotelaria/restaurante/equipe", nome: "Equipe", descricao: "Colaboradores e funções", alias: ["/hotelaria/ab/equipe"] },
    ],
  },
];

const TODOS = DESTINOS.flatMap((destino) => destino.itens);

function correspondeExato(item: Item, local: string): boolean {
  return local === item.href || Boolean(item.alias?.includes(local));
}

function ativo(item: Item, local: string): boolean {
  if (correspondeExato(item, local)) return true;
  return local.startsWith(item.href + "/");
}

/** Item atual: caminho exato e alias antes do prefixo; entre prefixos, o mais específico. */
function itemAtual(local: string): Item | undefined {
  const exatos = TODOS.filter((item) => correspondeExato(item, local));
  if (exatos.length > 0) return exatos[0];
  return TODOS.filter((item) => ativo(item, local)).sort((a, b) => b.href.length - a.href.length)[0];
}

export default function RestaurantModulesNav() {
  const [location] = useLocation();
  const [filtro, setFiltro] = useState("");
  const shellProvidesNavigation = useContext(HotelariaLayoutContext);

  if (shellProvidesNavigation) return null;

  const atual = itemAtual(location);
  const destinoAtual =
    DESTINOS.find((destino) => destino.itens.some((item) => ativo(item, location))) ?? DESTINOS[0]!;
  const consulta = filtro.trim().toLocaleLowerCase("pt-BR");
  const resultados = consulta
    ? DESTINOS.flatMap((destino) => destino.itens
        .filter((item) => `${destino.nome} ${item.nome} ${item.descricao ?? ""}`.toLocaleLowerCase("pt-BR").includes(consulta))
        .map((item) => ({ destino: destino.nome, item })))
    : null;

  return (
    <div className="mb-4 w-full min-w-0 space-y-2">
      <nav
        aria-label="Áreas do restaurante"
        className="flex w-full flex-wrap items-center gap-1 rounded-xl border bg-card p-1.5"
      >
        <Link href="/hotelaria" className="hidden rounded-lg px-2 py-2 text-sm text-muted-foreground hover:bg-muted sm:inline-flex">
          ← Hotelaria
        </Link>
        {DESTINOS.map((destino) => {
          const ativoDestino = destino.nome === destinoAtual.nome;
          return (
            <Link
              key={destino.nome}
              href={destino.itens[0]!.href}
              aria-current={ativoDestino ? "true" : undefined}
              className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                ativoDestino ? "bg-primary text-primary-foreground" : "hover:bg-muted"
              }`}
            >
              {destino.nome}
            </Link>
          );
        })}
      </nav>

      <div className="flex flex-wrap items-center gap-2 px-1">
        <label className="sr-only" htmlFor="filtro-telas-restaurante">Filtrar telas do restaurante</label>
        <input
          id="filtro-telas-restaurante"
          type="search"
          value={filtro}
          onChange={(event) => setFiltro(event.target.value)}
          placeholder="Filtrar telas e funções…"
          className="min-h-9 w-full max-w-xs rounded-full border bg-card px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        {resultados ? (
          resultados.length > 0 ? resultados.map(({ destino, item }) => (
            <Link
              key={item.href}
              href={item.href}
              title={item.descricao}
              onClick={() => setFiltro("")}
              className="inline-flex min-h-9 items-center gap-2 rounded-full border bg-card px-3 text-sm hover:bg-muted"
            >
              <span>{item.nome}</span>
              <span className="text-xs text-muted-foreground">{destino}</span>
            </Link>
          )) : <span role="status" className="py-2 text-sm text-muted-foreground">Nenhuma tela encontrada.</span>
        ) : destinoAtual.itens.map((item) => {
          const selecionado = atual?.href === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={selecionado ? "page" : undefined}
              title={item.descricao}
              className={`inline-flex min-h-9 items-center rounded-full px-3 text-sm transition-colors ${
                selecionado
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              {item.nome}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
