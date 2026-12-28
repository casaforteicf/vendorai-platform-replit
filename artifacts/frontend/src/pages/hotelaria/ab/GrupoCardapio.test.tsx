import {it,expect,vi,afterEach} from "vitest";
import {render,screen,fireEvent,cleanup} from "@testing-library/react";
import {GrupoCardapio,chaveGrupo,nomeGrupo} from "./GrupoCardapio";
afterEach(cleanup);
it("não mistura origem com o nome nem junta seções distintas",()=>{
  expect(nomeGrupo("ESTUFA · COMPRADO")).toBe("ESTUFA");
  expect(nomeGrupo("Doces · Pré-produção")).toBe("Doces · Pré-produção");
  expect(chaveGrupo("buffet","Pães")).toBe(chaveGrupo("buffet","paes"));
  expect(chaveGrupo("saladas","A")).not.toBe(chaveGrupo("buffet","A"));
});
const itens=[{id:"1",item:"Chipa",versao:"v"},{id:"2",item:"Coxinha",versao:"v"}];
function abrir(){
  const salvar=vi.fn();
  render(<GrupoCardapio nome="Estufa" opcoes={["Salgados"]} itens={itens} ocupado={false} erro={null} fechar={vi.fn()} salvar={salvar}/>);
  return salvar;
}
it("renomeia todos ou cria novo grupo só com a seleção",()=>{
  const salvar=abrir();
  fireEvent.change(screen.getByLabelText("Nome do grupo"),{target:{value:"Assados"}});
  fireEvent.click(screen.getByText("Renomear grupo"));
  expect(salvar).toHaveBeenCalledWith("Assados",itens);
  fireEvent.click(screen.getByLabelText("Coxinha"));
  fireEvent.click(screen.getByText("Criar grupo com a seleção"));
  expect(salvar).toHaveBeenLastCalledWith("Assados",[itens[0]]);
});
it("move para grupo existente e permite restaurar",()=>{
  const salvar=abrir();
  fireEvent.change(screen.getByRole("combobox"),{target:{value:"Salgados"}});
  fireEvent.click(screen.getByText("Mover para Salgados"));
  expect(salvar).toHaveBeenCalledWith("Salgados",itens);
  fireEvent.click(screen.getByText("Restaurar grupo original"));
  expect(salvar).toHaveBeenLastCalledWith(null,itens);
});
