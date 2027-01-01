import { listarCardapios, listarFichas } from "@/lib/ab/client";
import { precoPendente } from "./agenda-dia";
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import AgendaCardapios from "./AgendaCardapios";
import { abFetch } from "@/lib/ab/http";
vi.mock("@/lib/ab/http", () => ({
  abFetch: vi.fn(async () => ({ disponivel: true, ids: ["1"] })),
  mensagemApi: String,
}));
vi.mock("@/lib/ab/client", () => ({
  listarCardapios: vi.fn(async () => []),
  listarFichas: vi.fn(async () => []),
  listarInsumos: async () => [],
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it("cria um evento avulso sem editar a matriz nem gravar automaticamente", async () => {
  render(
    <AgendaCardapios
      auth={{ tenantId: "hotel", token: "teste" }}
      data="2026-12-27"
      servicos={[]}
      selecionar={vi.fn()}
      recarregar={vi.fn()}
    />,
  );
  fireEvent.click(await screen.findByText("Novo evento"));
  const digitar = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  digitar("Nome do evento", "Recepção");
  digitar("Horário", "18:30");
  digitar("Adultos equivalentes", "40");
  digitar("Nome do cardápio", "Mexicano");
  fireEvent.click(screen.getByText("Criar e montar cardápio"));
  expect(abFetch).toHaveBeenCalledTimes(1);
  expect(vi.mocked(abFetch).mock.calls[0]![1]).toBe("/agenda-dia");
  fireEvent.click(screen.getByText("Salvar rascunho"));
  await waitFor(() => expect(abFetch).toHaveBeenCalledTimes(2));
  const [, url, init] = vi.mocked(abFetch).mock.calls[1]!;
  expect(url).toBe("/agenda-dia");
  expect(JSON.parse(String(init?.body)).eventos[0]).toMatchObject({
    ativo: false,
    hora: "18:30",
    base: 40,
    servico: "evento",
    menu: { nome: "Mexicano", pratos: [] },
  });
});
it("mantém a agenda fechada quando o banco ainda não recebeu a coluna", async () => {
  vi.mocked(abFetch).mockResolvedValueOnce({ disponivel: false });
  render(
    <AgendaCardapios
      auth={{ tenantId: "hotel", token: "teste" }}
      data="2026-12-27"
      servicos={[]}
      selecionar={vi.fn()}
      recarregar={vi.fn()}
    />,
  );
  expect(await screen.findByText(/Agenda em atualização/)).toBeTruthy();
  expect(screen.queryByText("Novo evento")).toBeNull();
  expect(abFetch).toHaveBeenCalledTimes(1);
});
it("exibe a programação, troca a data e permite abrir o cardápio pelo horário", async () => {
  const selecionar = vi.fn();
  render(
    <AgendaCardapios
      hotel="AJ Thermas Iraí"
      auth={{ tenantId: "hotel", token: "teste" }}
      data="2026-12-31"
      servicos={[
        { chave: "cafe_manha", rotulo: "Café da manhã", horario: "07:00", base: 85 },
        { chave: "jantar", rotulo: "Jantar", horario: "19:30", base: 85 },
      ]}
      selecionar={selecionar}
      recarregar={vi.fn()}
    />,
  );
  expect(await screen.findByText("Programação")).toBeVisible();
  expect(screen.getByText("THERMAS IRAÍ")).toBeVisible();
  fireEvent.click(screen.getByLabelText("Próximo dia"));
  expect(selecionar).toHaveBeenCalledWith("2027-01-01");
  fireEvent.click(screen.getByText("07:00"));
  expect(screen.getByText("‹ Eventos do dia")).toBeVisible();
  expect(screen.getByText("Pratos · 0")).toBeVisible();
  expect(screen.getByText("Salvar rascunho")).toBeVisible();
  expect(screen.getByText("Usar nesta data")).toBeVisible();
});

it("preserva o formulário ao cancelar a saída e recupera apenas a edição do usuário", async () => {
  const confirmar = vi.spyOn(window, "confirm").mockReturnValue(false);
  const tela = (id: string) => <AgendaCardapios usuarioId={id} auth={{tenantId:"aj",token:"teste"}}
    data="2026-12-31" servicos={[]} selecionar={vi.fn()} recarregar={vi.fn()} />;
  try {
    const primeira = render(tela("a"));
    fireEvent.click(await screen.findByText("Novo evento"));
    fireEvent.change(screen.getByLabelText("Nome do evento"), {target:{value:"Recepção"}});
    fireEvent.click(screen.getByText("Voltar"));
    expect(confirmar).toHaveBeenCalled();
    expect(screen.getByLabelText("Nome do evento")).toHaveValue("Recepção");
    fireEvent.change(screen.getByLabelText("Horário"),{target:{value:"18:00"}});
    fireEvent.change(screen.getByLabelText("Nome do cardápio"),{target:{value:"Mexicano"}});
    fireEvent.change(screen.getByLabelText("Adultos equivalentes"),{target:{value:"40"}});
    fireEvent.click(screen.getByText("Criar e montar cardápio"));
    expect(await screen.findByText("Salvar rascunho")).toBeVisible();
    primeira.unmount();
    const outra = render(tela("b"));
    await screen.findByText("Novo evento");
    expect(screen.queryByText("Recuperar edição")).toBeNull();
    outra.unmount();
    render(tela("a"));
    fireEvent.click(await screen.findByText("Recuperar edição"));
    expect(screen.getByText("Salvar rascunho")).toBeVisible();
    expect(vi.mocked(abFetch).mock.calls.every(c => !c[2]?.method)).toBe(true);
    fireEvent.click(screen.getByText("Salvar rascunho"));
    await waitFor(() => expect(sessionStorage.getItem(JSON.stringify(["aj:agenda:1","aj","a","2026-12-31"]))).toBeNull());
  } finally { confirmar.mockRestore(); }
});
it("identifica o preço zero sem cobrar a água explicitamente zerada", () => {
  expect(precoPendente({nome:"Frango",preco:0})).toBe(true);
  expect(precoPendente({nome:"Água",preco:0})).toBe(false);
  expect(precoPendente({nome:"Frango",preco:19})).toBe(false);
});

it("abre o evento do briefing e não soma o rascunho ao custo em operação", async () => {
  const data = "2026-12-31";
  const menus = [40,85].map((base,i) => ({
    id:"m"+i, data, servico:"evento", ativo:i===1, itens:[], updatedAt:"2026-12-27",
    nome:"Menu "+i, agendaDia:{
      evento:i===1?"Banquete":"Recepção", hora:i===1?"20:00":"18:00", base, alternativas:[],
      menu:{nome:"Menu "+i, grupos:["Principal"], pratos:[{nome:"Frango",grupo:"Principal",percentual:100,
        preparo:"",insumos:[{nome:"Frango",id:"f",gramas:150,preco:19}]}]},
    },
  }));
  vi.mocked(listarCardapios).mockResolvedValueOnce(menus as unknown as Awaited<ReturnType<typeof listarCardapios>>);
  window.history.replaceState(null,"","/?data="+data+"&evento=m1");
  try {
    render(<AgendaCardapios auth={{tenantId:"aj",token:"teste"}} data={data} servicos={[]} selecionar={vi.fn()} recarregar={vi.fn()}/>);
    expect(await screen.findByText(/20:00 · Banquete/)).toBeVisible();
    fireEvent.click(screen.getByText("‹ Eventos do dia"));
    expect(screen.getByText("Estimativa do dia").parentElement).toHaveTextContent("242,25");
    expect(screen.getByText(/Rascunhos fora do total/)).toHaveTextContent("114,00");
  } finally { window.history.replaceState(null,"","/"); }
});

it("recupera a nova data do evento após recarregar o dia de origem", async () => {
  const props = {usuarioId:"datas", auth:{tenantId:"aj",token:"teste"}, data:"2026-12-30",
    servicos:[], selecionar:vi.fn(), recarregar:vi.fn()};
  const chave = JSON.stringify(["aj:agenda:1","aj","datas",props.data]);
  try {
    const tela = render(<AgendaCardapios {...props} />);
    fireEvent.click(await screen.findByText("Novo evento"));
    for (const [label,value] of [["Nome do evento","Ceia"],["Data","2026-12-31"],["Horário","20:45"]] as const)
      fireEvent.change(screen.getByLabelText(label),{target:{value}});
    fireEvent.click(screen.getByText("Criar e montar cardápio"));
    await screen.findByText("Salvar rascunho");
    tela.unmount();
    render(<AgendaCardapios {...props} />);
    fireEvent.click(await screen.findByText("Recuperar edição"));
    expect(screen.getByText(/31\/12\/2026 · 20:45 · Ceia/)).toBeVisible();
    fireEvent.click(screen.getByText("Salvar rascunho"));
    await waitFor(() => expect(props.selecionar).toHaveBeenCalledWith("2026-12-31"));
  } finally { sessionStorage.removeItem(chave); }
});

it("abre o importador diário sem gravar antes da conferência",async()=>{
  render(<AgendaCardapios auth={{tenantId:"aj",token:"teste"}} data="2027-01-01"
    servicos={[{chave:"almoco",rotulo:"Almoço",horario:"11:30",base:90}]} selecionar={vi.fn()} recarregar={vi.fn()}/>);
  fireEvent.click(await screen.findByRole("button",{name:"Importar cardápios"}));
  fireEvent.change(screen.getByLabelText("Serviço padrão"),{target:{value:"almoco"}});
  fireEvent.change(screen.getByLabelText("Ou cole os cardápios"),{target:{value:"Frango\nPeixe"}});
  fireEvent.click(screen.getByRole("button",{name:"Revisar importação"}));
  expect(await screen.findByText("2 prato(s) para revisar")).toBeVisible();
  expect(screen.getByRole("button",{name:"Salvar cardápios como rascunho"})).toBeDisabled();
  expect(vi.mocked(abFetch).mock.calls.every(c=>!c[2]?.method)).toBe(true);
});

it("revisa percentual explícito e remapeia datas e grupos em lote antes de salvar", async () => {
  render(<AgendaCardapios auth={{tenantId:"aj",token:"teste"}} data="2027-01-01"
    servicos={[{chave:"almoco",rotulo:"Almoço",horario:"11:30",base:90}]} selecionar={vi.fn()} recarregar={vi.fn()}/>);
  fireEvent.click(await screen.findByRole("button",{name:"Importar cardápios"}));
  fireEvent.change(screen.getByLabelText("Ou cole os cardápios"),{target:{value:"14/09/2023;almoco;11:30;Principal;Bife;30%;\n14/09/2023;almoco;11:30;Principal;Frango;70;%"}});
  fireEvent.click(screen.getByRole("button",{name:"Revisar importação"}));
  expect(await screen.findByText(/com data anterior/)).toBeVisible();
  expect(screen.getByDisplayValue("30")).toBeVisible();
  fireEvent.click(screen.getByLabelText(/Todos \(0\)/));
  fireEvent.change(screen.getByLabelText("Nova data"),{target:{value:"2027-01-01"}});
  fireEvent.change(screen.getByLabelText("Novo grupo"),{target:{value:"Proteínas"}});
  fireEvent.click(screen.getByRole("button",{name:"Aplicar aos selecionados"}));
  expect(screen.queryByText(/com data anterior/)).toBeNull();
  expect(screen.getAllByDisplayValue("Proteínas")).toHaveLength(2);
  expect(screen.getByRole("button",{name:"Salvar cardápios como rascunho"})).toBeDisabled();
});

it("compõe o rascunho com várias fichas, mantém a seleção na busca e rejeita duplicatas", async () => {
  const fs = ["Maminha", "Alcatra", "Frango"].map((nome,i) => ({
    id:String(i), nome, ativo:true, insumos:[{insumoId:String(i),insumoNome:nome,unidadeBase:"g",quantidadePorPorcao:80}]
  }));
  vi.mocked(listarFichas).mockResolvedValueOnce(fs as unknown as Awaited<ReturnType<typeof listarFichas>>);
  render(<AgendaCardapios auth={{tenantId:"lote",token:"teste"}} data="2027-01-05"
    servicos={[]} selecionar={vi.fn()} recarregar={vi.fn()}/>);
  const clicar = (s:string) => fireEvent.click(screen.getByText(s));
  const preencher = (s:string,value:string) => fireEvent.change(screen.getByLabelText(s),{target:{value}});
  fireEvent.click(await screen.findByText("Novo evento"));
  preencher("Nome do evento","Festa");
  preencher("Horário","18:30");
  preencher("Adultos equivalentes","40");
  preencher("Nome do cardápio","Buffet");
  clicar("Criar e montar cardápio");
  clicar("Adicionar prato");
  fireEvent.click(screen.getByLabelText("Selecionar Maminha"));
  preencher("Buscar ficha","Alcatra");
  fireEvent.click(screen.getByLabelText("Selecionar Alcatra"));
  preencher("Porções de Maminha (%)","0");
  clicar("Incluir selecionadas (2)");
  expect(screen.getByText(/Confira o percentual de porções/)).toBeVisible();
  preencher("Porções de Maminha (%)","35,5");
  clicar("Incluir selecionadas (2)");
  clicar("Adicionar prato");
  fireEvent.click(screen.getByLabelText("Selecionar Frango"));
  fireEvent.click(screen.getByLabelText("Selecionar Maminha"));
  clicar("Incluir selecionadas (2)");
  expect(screen.getByText(/já está no cardápio/)).toBeVisible();
  expect(vi.mocked(abFetch).mock.calls.every(c=>!c[2]?.method)).toBe(true);
  clicar("Voltar");
  clicar("Salvar rascunho");
  await waitFor(()=>expect(vi.mocked(abFetch).mock.calls.some(c=>c[2]?.method==="POST")).toBe(true));
  const request=vi.mocked(abFetch).mock.calls.find(c=>c[2]?.method==="POST")!;
  expect(JSON.parse(String(request[2]?.body)).eventos[0].menu.pratos[0].percentual).toBe(35.5);
  expect(JSON.parse(String(request[2]?.body)).eventos[0].menu.pratos.map((p:{nome:string})=>p.nome)).toEqual(["Maminha","Alcatra"]);
});
