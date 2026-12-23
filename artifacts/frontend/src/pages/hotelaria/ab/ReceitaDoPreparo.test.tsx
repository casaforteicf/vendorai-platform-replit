import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ReceitaDoPreparo } from "./ReceitaDoPreparo";

afterEach(cleanup);
const preparo = {id:"b", nome:"Bife na chapa", servico:"Almoço", porcoes:151.2, custo:7.56, parcial:true};
const ficha = {id:"b",nome:preparo.nome,modoPreparo:"Grelhar",ativo:true,observacoes:null,rendimentoPorcoes:"10",
  insumos:[{id:"i",fichaId:"b",insumoId:"c",insumoNome:"Carne",quantidadePorPorcao:"125",fatorCorrecao:"1.2",unidadeBase:"g" as const,ordem:0}]};
it("abre por ID, usa a previsão do prato e distingue custo parcial", () => {
  const fechar=vi.fn();
  render(<ReceitaDoPreparo preparo={preparo} fechar={fechar} fichas={[{...ficha,id:"a",modoPreparo:"Outra receita"},ficha]}/>);
  expect(screen.getByText("Grelhar")).toBeTruthy();
  expect(screen.queryByText("Outra receita")).toBeNull();
  expect(screen.getByText("150 g")).toBeTruthy();
  expect(screen.getByText("22,68 kg")).toBeTruthy();
  expect(screen.getByText(/parcial/)).toBeTruthy();
  fireEvent.click(screen.getByText("Voltar ao cardápio"));
  expect(fechar).toHaveBeenCalled();
});
it("não substitui uma ficha ausente por outra de mesmo nome", () => {
  render(<ReceitaDoPreparo preparo={preparo} fichas={[{...ficha,id:"a"}]} fechar={vi.fn()}/>);
  expect(screen.getByText(/Ficha indisponível/)).toBeTruthy();
  expect(screen.queryByText("Grelhar")).toBeNull();
});

import { linhaPreco } from "./PrecosReceita";
import { waitFor } from "@testing-library/react";

const carne = {id:"c",nome:"Carne",unidade:"kg",codigo:null,precoUnitario:null};
it("converte g para kg e impede alterações com precisão não suportada",()=>{
  const i = ficha.insumos[0]!;
  expect(linhaPreco(i,[carne],"39,90").custo! * 151.2).toBeCloseTo(904.932);
  expect(linhaPreco(i,[{...carne,unidade:"g"}],"39,90").payload.preco).toBeCloseTo(0.0399);
  expect(linhaPreco(i,[{...carne,unidade:"g"}],"39,99").erro).toBe(true);
  expect(linhaPreco(i,[{...carne,unidade:"ml"}],"42").bloqueado).toBe(true);
});
it("confirma antes de gravar o preço do insumo da ficha",async()=>{
  const salvar=vi.fn();
  const mock=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({insumos:[carne]})))
    .mockResolvedValueOnce(new Response(JSON.stringify({ok:true})));
  vi.stubGlobal("fetch",mock);
  try {
    render(<ReceitaDoPreparo auth={{tenantId:"hotel",token:"teste"}} preparo={preparo} fichas={[ficha]} fechar={vi.fn()} salvo={salvar}/>);
    fireEvent.click(screen.getByText("Adicionar ou editar custos"));
    fireEvent.change(await screen.findByLabelText("Preço de Carne por kg"),{target:{value:"39,90"}});
    // Com um único insumo, a linha e o total exibem o mesmo preço.
    expect(screen.getByText(/^R\$\s*904,93 no serviço$/)).toBeTruthy();
    expect(screen.getByText(/^Serviço · R\$\s*904,93$/)).toBeTruthy();
    const botao = screen.getByText("Salvar custos") as HTMLButtonElement;
    expect(botao.disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(botao);
    await waitFor(()=>expect(salvar).toHaveBeenCalledTimes(1));
    expect(mock.mock.calls[1]![0]).toBe("/api/tenants/hotel/ab/fichas-tecnicas/b/precos");
    expect(JSON.parse(mock.mock.calls[1]![1].body).itens).toEqual([{linha:"i",produto:"c",unidade:"kg",preco:39.9,anterior:null}]);
  } finally {vi.unstubAllGlobals();}
});
