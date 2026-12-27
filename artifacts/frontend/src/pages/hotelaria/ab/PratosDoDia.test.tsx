import {afterEach,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {PratosDoDia} from "./PratosDoDia";
import {criarFicha,listarCardapios,listarInsumos,type FichaTecnica,type Cardapio} from "@/lib/ab/client";

vi.mock("@/lib/ab/client",()=>({
  criarFicha:vi.fn(), listarCardapios:vi.fn(), listarInsumos:vi.fn(), mensagemDoErro:()=>"Falha ao carregar"
}));
afterEach(()=>{cleanup();vi.clearAllMocks();});
const ficha:FichaTecnica={id:"f",nome:"Pão francês",ativo:true,rendimentoPorcoes:"1",modoPreparo:null,observacoes:null,insumos:[]};
const props={auth:{tenantId:"hotel",token:"teste"},data:"2026-12-27",servico:"cafe_manha" as const,fichas:[ficha],
  ids:[],ocupado:false,incluir:vi.fn(),copiar:vi.fn()};
it("adiciona em um clique sem salvar a data automaticamente",()=>{
  render(<PratosDoDia {...props}/>);
  fireEvent.change(screen.getByPlaceholderText("Buscar prato pelo nome"),{target:{value:"pao"}});
  fireEvent.click(screen.getByRole("button",{name:/Pão francês/}));
  expect(props.incluir).toHaveBeenCalledWith(ficha);
  expect(criarFicha).not.toHaveBeenCalled();
});
it("cria com o vínculo do catálogo e devolve a receita ao editor",async()=>{
  vi.mocked(listarInsumos).mockResolvedValue([{id:"fr",nome:"Frango",unidade:"kg",codigo:null}]);
  const nova={...ficha,id:"n",nome:"Frango assado"};
  vi.mocked(criarFicha).mockResolvedValue(nova);
  render(<PratosDoDia {...props}/>);
  fireEvent.click(screen.getByRole("button",{name:/Criar prato/}));
  await screen.findByRole("option",{name:/Frango/});
  await waitFor(()=>expect((screen.getByRole("combobox") as HTMLSelectElement).matches(":disabled")).toBe(false));
  fireEvent.change(screen.getByLabelText("Nome do prato"),{target:{value:nova.nome}});
  fireEvent.change(screen.getByRole("combobox"),{target:{value:"fr"}});
  fireEvent.change(screen.getByLabelText("g por porção"),{target:{value:"150"}});
  fireEvent.click(screen.getByText("Salvar receita e adicionar"));
  await waitFor(()=>expect(props.incluir).toHaveBeenCalledWith(nova));
  expect(criarFicha).toHaveBeenCalledWith(props.auth,expect.objectContaining({rendimentoPorcoes:1,
    insumos:[expect.objectContaining({insumoId:"fr",quantidadePorPorcao:150})]}));
});
it("busca a data de origem para o serviço aberto",async()=>{
  const menu={data:"2026-12-20",servico:props.servico,id:"m",nome:"Colonial",ativo:true,itens:[{fichaId:"f"}]} as Cardapio;
  vi.mocked(listarCardapios).mockResolvedValue([menu]);
  render(<PratosDoDia {...props}/>);
  fireEvent.click(screen.getByText("Copiar de outra data"));
  fireEvent.change(screen.getByLabelText("Data de origem"),{target:{value:menu.data}});
  fireEvent.click(await screen.findByRole("button",{name:/Colonial/}));
  expect(listarCardapios).toHaveBeenCalledWith(props.auth,{data:menu.data,servico:props.servico});
  expect(props.copiar).toHaveBeenCalledWith(menu);
});
