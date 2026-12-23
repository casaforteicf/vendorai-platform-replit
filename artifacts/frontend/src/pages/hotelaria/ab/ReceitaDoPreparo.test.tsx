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
