import { describe, expect, it } from "vitest";
import { ajustarLote, dataImportada, datasSelecionadas, lerCardapios, validarLinhas } from "./importacao-dia";

describe("importação diária A&B",()=>{
  it("separa as datas e serviços sem usar PAX do documento",()=>{
    const r=lerCardapios("data;servico;hora;grupo;prato;fator;unidade\n# Adultos 84, crianças 17\n31/12/2026;Jantar;19:30;Proteínas;Salmão;1;porcao\n2027-01-01;Café da manhã;07:00;Pães;Pão de queijo;0,6;unidade","2026-12-28","");
    expect(r.linhas.map(l=>[l.data,l.servico,l.percentual])).toEqual([["2026-12-31","jantar","100"],["2027-01-01","cafe_manha",""]]);
    expect(validarLinhas(r.linhas).size).toBe(2);
    expect(r.avisos).toHaveLength(1);
  });
  it("repite dias selecionados inclusive na virada do ano",()=>{
    expect(datasSelecionadas("2026-12-28","2027-01-03",[1,7])).toEqual(["2026-12-28","2027-01-03"]);
    expect(()=>datasSelecionadas("2026-12-28","2027-04-01",[1])).toThrow(/62 dias/);
  });
  it("não normaliza datas impossíveis nem aceita destino em branco",()=>{
    expect(dataImportada("31/02/2027")).toBe("");
    const r=lerCardapios("2027-02-31;jantar;19:30;Principal;Frango;1;porcao","2026-12-28","");
    expect(()=>validarLinhas(r.linhas)).toThrow(/Confira data/);
  });
  it("impede duplicata e horário divergente por data/serviço",()=>{
    const l=lerCardapios("2027-01-01;almoco;11:30;Principal;Frango;1;porcao","2026-12-28","").linhas[0]!;
    expect(()=>validarLinhas([l,{...l,prato:" FRANGO "}])).toThrow(/repetido/);
    expect(()=>validarLinhas([l,{...l,prato:"Peixe",hora:"12:00"}])).toThrow(/Horários diferentes/);
  });
  it("preserva a linha de pré-produção como pendência e lê colunas com aspas",()=>{
    const r=lerCardapios('2027-01-01;cafe_manha;07:00;Pães;"Pão; integral";0,4;fatia\n2027-01-01;cafe_manha;07:00;Pré-produção;Bolo;10;unidade',"2026-12-28","");
    expect(r.linhas[0]?.prato).toBe("Pão; integral");
    expect(r.linhas[0]?.percentual).toBe("");
    expect(r.avisos[0]).toContain("Pré-produção");
  });
  it("aceita pratos simples colados e marca porções pendentes",()=>{
    const r=lerCardapios("Proteínas:\n- Frango\n- Peixe","2027-01-01","almoco");
    expect(r.linhas.map(l=>[l.prato,l.grupo,l.percentual])).toEqual([["Frango","Proteínas",""],["Peixe","Proteínas",""]]);
  });
});

describe("Revisão dos pratos da agenda",()=>{
  const ler=(campo:string)=>lerCardapios("14/09/2023;almoco;11:30;Proteínas;Bife;"+campo,"2026-12-30","").linhas[0]!;
  it.each([["30%;","30"],["30;%","30"],["0,30;porção","30"],["30,5%;porcao","30.5"],["0,30;%","0.3"],["30%;kg",""],["0,300;kg",""],["#VALUE!;%",""]])("interpreta %s",(campo,valor)=>{
    expect(ler(campo).percentual).toBe(valor);
  });
  it("remapeia apenas selecionados e preserva a origem",()=>{
    const a=ler("30;%");
    const b={...a,prato:"Frango"};
    const alterados=ajustarLote([a,b],new Set([0]),"2026-12-30","Carnes");
    expect(alterados).toEqual([{...a,grupo:"Carnes",data:"2026-12-30"},b]);
    expect(a.data).toBe("2023-09-14");
    expect(alterados[0]?.fonte).toContain("14/09/2023");
  });
});

it("distingue percentual explícito, fração, peso e erro de planilha",async()=>{
  const {consumoImportado:c}=await import("./importacao-dia");
  expect(c("30%","").percentual).toBe("30");
  expect(c("30","%").percentual).toBe("30");
  expect(c("0,30","fração percentual").percentual).toBe("30");
  expect(c("0,30","").percentual).toBe("");
  expect(c("0,300","kg").gramas).toBe(300);
  expect(c("300 g","").gramas).toBe(300);
  expect(c("10.305 g","").gramas).toBe(10305);
  expect(c("5.152,5","g").gramas).toBe(5152.5);
  expect(c("30%","kg").percentual).toBe("");
  const r=lerCardapios("14/09/2023;almoco;11:30;Proteínas;Bife;30%;\n14/09/2023;almoco;11:30;Saladas;Alface;#VALUE!;g","2099-01-01","");
  expect(r.linhas[0]).toMatchObject({percentual:"30",data:"2023-09-14"});
  expect(r.avisos[0]).toContain("Alface");
  expect(()=>validarLinhas([r.linhas[0]!,{...r.linhas[0]!,grupo:"Saladas"}])).toThrow(/repetido/);
});
