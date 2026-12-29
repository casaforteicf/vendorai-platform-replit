import type { CardapioServico } from "@/lib/ab/client";

export const normalizar = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase().replace(/\s+/g, " ");
export const servicosImportaveis: CardapioServico[] = ["cafe_manha","lanche_manha","almoco","lanche_tarde","jantar","refeitorio","refeitorio_noite","evento","outro"];
const aliases: Record<string, CardapioServico> = {
  "cafe da manha":"cafe_manha", "cafe":"cafe_manha", "almoco":"almoco", "jantar":"jantar", "ceia":"jantar",
  "tematica 11h":"lanche_manha", "tematico 11h":"lanche_manha", "lanche da manha":"lanche_manha",
  "tematica 17h":"lanche_tarde", "tematico 17h":"lanche_tarde", "lanche da tarde":"lanche_tarde",
  "refeitorio diurno":"refeitorio", "refeitorio noturno":"refeitorio_noite", "marmitas":"refeitorio_noite",
  "evento":"evento", "eventos":"evento",
};
export function servicoImportado(s: string): CardapioServico | "" {
  const k = normalizar(s);
  const slug = k.replace(/ /g, "_") as CardapioServico;
  return servicosImportaveis.includes(slug) ? slug : aliases[k] ?? "";
}
export function dataImportada(s: string): string {
  const br = s.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const iso = br ? br[3]+"-"+br[2]!.padStart(2,"0")+"-"+br[1]!.padStart(2,"0") : s.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const d = new Date(iso+"T12:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10)===iso ? iso : "";
}
export type LinhaImportada = {
  data: string; servico: CardapioServico | ""; hora: string; grupo: string; prato: string;
  fator: string; unidade: string; fichaId: string; percentual: string; fonte: string;
};
// Percentual de porções da agenda. O rateio de peso é próprio da matriz.
function percentualImportado(fator:string, unidade:string) {
  const u=normalizar(unidade);
  const valor=fator.trim().match(/^(\d+(?:[.,]\d+)?)\s*(%)?$/);
  if(!valor) return "";
  const n=Number(valor[1]!.replace(",","."));
  const pontos=u==="%" || u==="percentual" || (valor[2] && (!u || u==="porcao"));
  const pct=pontos?n:["porcao","porcoes","fracao","fracao percentual"].includes(u)?n*100:NaN;
  if(!Number.isFinite(pct)||pct>2000||Math.abs(pct*10-Math.round(pct*10))>1e-7) return "";
  return String(Math.round(pct*10)/10);
}

export function ajustarLote(linhas:LinhaImportada[], indices:Set<number>, data:string, grupo:string) {
  if(data && !dataImportada(data)) throw Error("Data de destino inválida.");
  return linhas.map((l,i)=>indices.has(i)
    ? {...l,data:dataImportada(data)||l.data,grupo:grupo.trim()||l.grupo}
    : l);
}

function colunas(linha:string, separador:string):string[] {
  const campos:string[]=[];let atual="",aspas=false;
  for(let i=0;i<linha.length;i++){
    const c=linha[i]!;
    if(c==='"'){
      if(aspas&&linha[i+1]==='"'){atual+='"';i++;}
      else aspas=!aspas;
    }else if(c===separador&&!aspas){campos.push(atual.trim());atual="";}
    else atual+=c;
  }
  if(aspas)throw Error("Linha com aspas não encerradas. Confira a planilha.");
  campos.push(atual.trim());return campos;
}
export function lerCardapios(texto: string, data: string, servico: CardapioServico | "") {
  const linhas: LinhaImportada[] = [], avisos: string[] = [];
  let d = data, s = servico, g = "Principal", h = "";
  for (const raw of texto.split(/\r?\n/)) {
    const l = raw.trim();
    if (!l) continue;
    if (l.startsWith("#")) { if(l !== "#FIM") avisos.push(l.slice(1).trim()); continue; }
    const delimitador = raw.includes("\t") ? "\t" : ";";
    const c = colunas(raw,delimitador);
    if (c.length > 1 && ["data","servico"].includes(normalizar(c[0]??"")) && /^(servico|segmento)$/.test(normalizar(c[1]??""))) continue;
    if (c.length === 1) {
      const dt = dataImportada(l.replace(/^data\s*:?\s*/i,""));
      if (dt) { d=dt; s=servico; g="Principal"; h=""; continue; }
      const ss = servicoImportado(l.replace(/:$/,""));
      if (ss) { s=ss; g="Principal"; h=""; continue; }
      if (l.endsWith(":")) { g=l.slice(0,-1).trim(); continue; }
      if (/^data\s*:?\s*\d/i.test(l)) { avisos.push("Data não reconhecida: "+l); d=""; continue; }
      linhas.push({data:d,servico:s,hora:h,grupo:g,prato:l.replace(/^[-•]\s*/,""),fator:"",unidade:"",fichaId:"",percentual:"",fonte:l});
      continue;
    }
    // Novo formato: data;servico;hora;grupo;prato;fator;unidade.
    // Formato legado do briefing: servico;segmento;grupo;item;por_pessoa;unidade;quantidade;dias;responsavel.
    const legado = !!servicoImportado(c[0]??"") && c.length>=6;
    const dt = legado ? d : (c[0] ? dataImportada(c[0]) : d);
    const ss = legado ? servicoImportado(c[0]!) : (c[1] ? servicoImportado(c[1]) : s);
    const grupo = legado ? [c[1],c[2]].filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i).join(" · ") : c[3]||g;
    const prato = legado ? c[3] : c[4];
    const fator = (legado ? c[4] : c[5])??"", unidade = (legado ? c[5] : c[6])??"";
    if (!prato || !grupo) { avisos.push("Linha não interpretada: "+l); continue; }
    if (/produ[cç][aã]o/i.test(grupo)) { avisos.push("Pré-produção deve ser importada na programação do modelo: "+l); continue; }
    if (!dt || !ss) avisos.push("Confirme data e serviço: "+l);
    const pct = percentualImportado(fator,unidade);
    if (/^#|^=/.test(fator)) avisos.push("Confira a fórmula ou erro da planilha em "+prato);
    if(!pct && (fator.includes("%") || ["%","percentual","porcao"].includes(normalizar(unidade))))
      avisos.push("Confira o percentual de porções: "+l);
    linhas.push({data:dt,servico:ss,hora:legado?"":(c[2]??""),grupo,prato,fator,unidade,fichaId:"",percentual:pct,fonte:l});
  }
  return {linhas,avisos};
}
export function datasSelecionadas(inicio: string, fim: string, dias: number[]) {
  if(!dataImportada(inicio)||!dataImportada(fim)||inicio>fim||!dias.length) throw Error("Confira o intervalo e os dias da semana.");
  const inicioMs=Date.parse(inicio+"T12:00:00Z"),fimMs=Date.parse(fim+"T12:00:00Z");
  if(fimMs-inicioMs>61*86400000) throw Error("Importe no máximo 62 dias por vez.");
  const datas: string[]=[];
  for(let t=inicioMs;t<=fimMs;t+=86400000) {
    const d=new Date(t);
    if(dias.includes(d.getUTCDay()||7)) datas.push(d.toISOString().slice(0,10));
  }
  return datas;
}
export function validarLinhas(linhas: LinhaImportada[]) {
  if(!linhas.length) throw Error("Adicione pelo menos um prato.");
  const vistas=new Set<string>(), grupos=new Map<string,LinhaImportada[]>();
  for (const l of linhas) {
    if(!dataImportada(l.data)||!l.servico||!servicosImportaveis.includes(l.servico)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(l.hora)||!l.grupo.trim()||!l.prato.trim()||l.grupo.length>120||l.prato.length>120)
      throw Error("Confira data, serviço, horário, grupo e prato em todas as linhas.");
    const p=l.percentual.trim()?Number(l.percentual.replace(",",".")):0;
    if (!Number.isFinite(p)||p<0||p>2000||Math.abs(p*10-Math.round(p*10))>1e-7) throw Error("Percentual inválido em "+l.prato+".");
    const chave=l.data+"|"+l.servico;
    const itens=grupos.get(chave)??[];
    if(itens.length && itens[0]!.hora!==l.hora) throw Error("Horários diferentes para o mesmo serviço/data. Separe a importação.");
    const id=chave+"|"+normalizar(l.prato);
    if(vistas.has(id)) throw Error("Prato repetido no mesmo serviço e data: "+l.prato+". Revise a duplicidade.");
    vistas.add(id); itens.push(l); grupos.set(chave,itens);
    if(itens.length>150)throw Error("Limite de 150 pratos por serviço.");
  }
  if(grupos.size>60) throw Error("Limite de 60 serviços por importação. Divida o período.");
  return grupos;
}

// Peso informado é referência de consumo. Não equivale a uma fração de uma ficha.
export function consumoImportado(fator:string, unidade:string) {
  const vazio = {percentual:percentualImportado(fator,unidade),gramas:null as number|null};
  const m=normalizar(fator).match(/^(\d+(?:[.,]\d+)*)\s*(%|g|kg|gramas?|quilos?)?$/);
  if (!m) return vazio;
  const u=normalizar(unidade);
  const medida=m[2]||u;
  if (m[2] && u && u!==medida && !(medida==="%" && ["porcao","percentual"].includes(u))) return vazio;
  const valor=m[1]!;
  const peso=/^(g|gramas?|kg|quilos?)$/.test(medida);
  const miles=/^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/.test(valor);
  if (!miles && !/^\d+(?:[.,]\d+)?$/.test(valor)) return vazio;
  const n=Number((miles && (peso||valor.includes(",")) ? valor.replace(/\./g,"") : valor).replace(",","."));
  if (!Number.isFinite(n)) return vazio;
  if (peso) return {...vazio,gramas:n*(/^(kg|quilos?)$/.test(medida)?1000:1)};
  return vazio;
}
