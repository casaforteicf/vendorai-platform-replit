import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));
vi.mock("@/pages/hotelaria/RestaurantModulesNav", () => ({ default: () => null }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { tenantId: "hotel-1" }, token: "token-de-teste" }),
}));

const {
  calcularMock,
  cotacaoMock,
  fetchMock,
} = vi.hoisted(() => ({
  calcularMock: vi.fn(),
  cotacaoMock: vi.fn(),
  fetchMock: vi.fn(),
}));

vi.mock("@/lib/ab/client", () => ({
  calcularNecessidadesSelecao: calcularMock,
  criarCotacao: cotacaoMock,
  listarFornecedores: vi.fn(),
  mensagemDoErro: (erro: unknown) => (erro instanceof Error ? erro.message : String(erro)),
}));

vi.mock("@/lib/ab/http", () => ({
  abFetch: fetchMock,
  mensagemApi: (erro: unknown) => (erro instanceof Error ? erro.message : String(erro)),
  formatarDataBR: (iso: string) => iso.split("-").reverse().join("/"),
  formatarNumero: (valor: number) => String(valor),
}));

import { listarFornecedores } from "@/lib/ab/client";
import { SERVICOS_REFEICAO_PADRAO } from "@/lib/ab/servicos";
import RevisaoSelecao from "./RevisaoSelecao";

const CALENDARIO = {
  inicio: "2026-12-24",
  dias: 2,
  days: [
    {
      data: "2026-12-24",
      servicos: {
        cafe_manha: { menu: "Café", pessoas: 100, equivalentes: 100 },
        jantar: { menu: "Ceia", pessoas: 80, equivalentes: 80 },
      },
    },
    {
      data: "2026-12-25",
      servicos: {
        cafe_manha: { menu: "Café", pessoas: 90, equivalentes: 90 },
        almoco: { menu: "Almoço de Natal", pessoas: 120, equivalentes: 120 },
      },
    },
  ],
};

const NECESSIDADE = {
  dias: [
    { data: "2026-12-24", servico: "jantar", ocupacao: 80, adultosEquivalentes: 80, menu: "Ceia" },
  ],
  necessidades: [
    { insumoId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", insumoNome: "Ave", unidade: "g", necessario: 19_200, disponivel: 5_000, comprar: 14_200 },
    { insumoId: "i-sal", insumoNome: "Sal", unidade: "g", necessario: 10, disponivel: 500, comprar: 0 },
  ],
  avisos: ["Gramaturas de categoria não aplicadas."],
};

describe("RevisaoSelecao — tela", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.sessionStorage.setItem("ab:selecao-compra", JSON.stringify({ datas: ["2026-12-24", "2026-12-25"] }));
    fetchMock.mockReset();
    window.history.replaceState(null, "", "/");
    fetchMock.mockImplementation(async (_, url) => url === "/servicos-refeicao"
      ? { servicos: SERVICOS_REFEICAO_PADRAO } : CALENDARIO);
    vi.mocked(listarFornecedores).mockResolvedValue([{ id: "f1", nome: "Fornecedor", ativo: true }] as Awaited<ReturnType<typeof listarFornecedores>>);
    calcularMock.mockReset();
    calcularMock.mockResolvedValue(NECESSIDADE);
    cotacaoMock.mockReset();
    cotacaoMock.mockResolvedValue({ id: "cotacao-1" });
  });

  it("preserva a seleção após remontar a revisão sem o armazenamento inicial", async () => {
    const primeira = render(<RevisaoSelecao />);
    await userEvent.click(await screen.findByLabelText("Jantar de 24/12/2026"));
    primeira.unmount();
    expect(sessionStorage.getItem("ab:selecao-compra")).toBeNull();
    render(<RevisaoSelecao />);
    expect(await screen.findByLabelText("Jantar de 24/12/2026")).not.toBeChecked();
    expect(screen.getByLabelText("Café da manhã de 25/12/2026")).toBeChecked();
  });

  it("preserva apenas o evento escolhido no planejamento inicial",async()=>{
    const data="2026-12-24",servico="evento";
    const eventos=["1","2"].map(n=>({cardapioId:"00000000-0000-4000-8000-00000000000"+n,nome:"Evento "+n,hora:"18:00",menu:"Petiscos",base:40}));
    const ocorrencias=[{data,servico,cardapioId:eventos[1]!.cardapioId}];
    sessionStorage.setItem("ab:selecao-compra",JSON.stringify({datas:[data],ocorrencias}));
    fetchMock.mockImplementation(async (_,url)=>url==="/servicos-refeicao"
      ? {servicos:SERVICOS_REFEICAO_PADRAO} : {days:[{data,servicos:{evento:{eventos}}}]});
    render(<RevisaoSelecao/>);
    await waitFor(()=>expect(calcularMock).toHaveBeenCalledWith(expect.anything(),ocorrencias));
  });

  it("separa dois eventos do mesmo serviço na compra e na impressão", async () => {
    const abrir = vi.spyOn(window,"open").mockReturnValue(null);
    const data = "2026-12-24";
    const eventos = [
      {cardapioId:"00000000-0000-4000-8000-000000000001",nome:"Recepção",hora:"18:00",menu:"Petiscos",base:40},
      {cardapioId:"00000000-0000-4000-8000-000000000002",nome:"Banquete",hora:"20:00",menu:"Ceia",base:85},
    ];
    sessionStorage.setItem("ab:selecao-compra",JSON.stringify({datas:[data]}));
    fetchMock.mockImplementation(async (_,url) => url === "/servicos-refeicao"
      ? {servicos:SERVICOS_REFEICAO_PADRAO} : {days:[{data,servicos:{evento:{eventos}}}]});
    try {
      render(<RevisaoSelecao />);
      await userEvent.click(await screen.findByLabelText(/Recepção/));
      expect(calcularMock.mock.calls.at(-1)?.[1]).toEqual([{data,servico:"evento",cardapioId:eventos[1]!.cardapioId}]);
      await userEvent.click(screen.getByText("Imprimir selecionadas"));
      expect(new URL(String(abrir.mock.calls[0]?.[0]),window.location.origin).searchParams.get("sel")).toBe(data+":"+eventos[1]!.cardapioId);
    } finally { abrir.mockRestore(); }
  });
  it("mostra um checkbox por refeição de cada data marcada", async () => {
    render(<RevisaoSelecao />);

    expect(await screen.findByLabelText("Jantar de 24/12/2026")).toBeInTheDocument();
    expect(screen.getByLabelText("Café da manhã de 24/12/2026")).toBeInTheDocument();
    expect(screen.getByLabelText("Almoço de 25/12/2026")).toBeInTheDocument();
  });

  it("calcula a necessidade só das ocorrências marcadas, sem o café", async () => {
    render(<RevisaoSelecao />);

    const cafe24 = await screen.findByLabelText("Café da manhã de 24/12/2026");
    const cafe25 = screen.getByLabelText("Café da manhã de 25/12/2026");
    await userEvent.click(cafe24);
    await userEvent.click(cafe25);

    await waitFor(() => {
      const ultima = calcularMock.mock.calls.at(-1)?.[1] as Array<{ data: string; servico: string }>;
      expect(ultima).toEqual([
        { data: "2026-12-24", servico: "jantar" },
        { data: "2026-12-25", servico: "almoco" },
      ]);
    });
  });

  it("mostra necessário, estoque e a comprar", async () => {
    render(<RevisaoSelecao />);

    expect(await screen.findByText("Ave")).toBeInTheDocument();
    expect(screen.getByText("19200")).toBeInTheDocument();
    expect(screen.getByText("14200")).toBeInTheDocument();
    // Sem falta, a coluna "a comprar" fica "—" em vez de zero.
    expect(screen.getByText("Sal")).toBeInTheDocument();
  });

  it("lista os avisos do cálculo", async () => {
    render(<RevisaoSelecao />);
    expect(await screen.findByText("Gramaturas de categoria não aplicadas.")).toBeInTheDocument();
  });

  it("só cria cotação após confirmação e apenas com as faltas", async () => {
    render(<RevisaoSelecao />);
    await screen.findByText("Ave");
    expect(cotacaoMock).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Criar cotação" }));
    expect(cotacaoMock).toHaveBeenCalledTimes(1);
    expect(cotacaoMock.mock.calls[0]![1]).toMatchObject({
      dataInicio: "2026-12-24", dataFim: "2026-12-25", fornecedorIds: ["f1"],
      itens: [{ insumoId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", quantidade: 14200 }],
    });
    expect(await screen.findByText("Abrir cotações")).toBeInTheDocument();
  });

  it("mostra a rejeição da cotação sem confirmar sucesso", async () => {
    cotacaoMock.mockRejectedValue(new Error("Cálculo pendente · faltam fichas e porções"));
    render(<RevisaoSelecao />);
    await screen.findByText("Ave");
    await userEvent.click(screen.getByRole("button", { name: "Criar cotação" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/faltam fichas e porções/);
    expect(screen.queryByText("Abrir cotações")).toBeNull();
  });

  it("permite escolher datas mesmo quando o acesso é direto", async () => {
    window.sessionStorage.clear();
    render(<RevisaoSelecao />);
    expect(screen.getByLabelText("Dia inicial")).toBeVisible();
    expect(screen.getByRole("button", { name: "Revisar serviços" })).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Dia inicial"), "2026-12-21");
    expect(screen.getByRole("button", { name: "Revisar serviços" })).toBeEnabled();
    expect(calcularMock).not.toHaveBeenCalled();
  });

  it("a URL prevalece e não inclui dias fora da seleção", async () => {
    window.history.replaceState(null, "", "/?datas=2026-12-25");
    render(<RevisaoSelecao />);
    await screen.findByText("Ave");
    expect(calcularMock.mock.calls.at(-1)?.[1]).toEqual([
      { data: "2026-12-25", servico: "cafe_manha" },
      { data: "2026-12-25", servico: "almoco" },
    ]);
    expect(screen.queryByLabelText("Jantar de 24/12/2026")).toBeNull();
  });

  it("não confunde falha HTTP 500 com estoque suficiente e permite repetir", async () => {
    calcularMock.mockRejectedValueOnce(new Error("HTTP 500"));
    render(<RevisaoSelecao />);
    expect(await screen.findByRole("alert")).toHaveTextContent("HTTP 500");
    expect(screen.queryByText(/Sem falta de insumo/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(await screen.findByText("Ave")).toBeVisible();
    expect(cotacaoMock).not.toHaveBeenCalled();
  });

  it("mantém o erro de fornecedores mesmo depois do cálculo", async () => {
    vi.mocked(listarFornecedores).mockRejectedValueOnce(new Error("Falha nos fornecedores"));
    render(<RevisaoSelecao />);
    await screen.findByText("Ave");
    expect(screen.getByRole("alert")).toHaveTextContent("Falha nos fornecedores");
    expect(screen.getByRole("button", { name: "Criar cotação" })).toBeDisabled();
  });

  it("não substitui o cálculo atual por uma resposta antiga", async () => {
    let resolver!: (d: typeof NECESSIDADE) => void;
    calcularMock.mockReturnValueOnce(new Promise<typeof NECESSIDADE>(resolve => { resolver = resolve; }));
    render(<RevisaoSelecao />);
    await userEvent.click(await screen.findByLabelText("Café da manhã de 24/12/2026"));
    expect(await screen.findByText("Ave")).toBeVisible();
    await act(async () => { resolver({ ...NECESSIDADE, necessidades: [] }); });
    expect(screen.getByText("Ave")).toBeVisible();
    expect(cotacaoMock).not.toHaveBeenCalled();
  });

  it("impede cálculo parcial quando falta uma data do calendário", async () => {
    fetchMock.mockImplementation(async (_, url) => url === "/servicos-refeicao"
      ? { servicos: SERVICOS_REFEICAO_PADRAO } : { days: CALENDARIO.days.slice(0, 1) });
    render(<RevisaoSelecao />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/datas incompletas/);
    expect(calcularMock).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Criar cotação" })).toBeDisabled();
  });
});
