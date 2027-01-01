import {conciliarRetiradas} from "./retiradas-servico.js";
import { camposCardapio, type AgendaPersistida } from "./agenda-coluna.js";
import { alinharPrevisoes, doHotel, usaOcupacaoDoDia } from "./ocupacao-aj.js";
import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import {
  abBriffingPrevisoesTable,
  abCardapioItensTable,
  abCardapioMatrizItensTable,
  abCardapioMatrizesTable,
  abCardapiosTable,
  abEstoqueInsumosTable, abRequisicoesTable,
  abFichaInsumosTable,
  abFichasTecnicasTable,
  insumosTable,
} from "@workspace/db";
import { withTenantTx } from "./escopo.js";
import { quantidadeComprada, quantidadeNaUnidadeDoInsumo } from "./comprado-custo.js";
import { classificarInsumo } from "./categorias-insumo.js";
import { diaSemanaISO } from "./quantitativo-cardapio.js";

/**
 * Motor ÚNICO de necessidade de compra do restaurante.
 *
 * Antes havia dois cálculos: o de `/planejamento/necessidades` (por intervalo
 * de datas, já somando itens comprados de fornecedor) e o de
 * `/planejamento/necessidades-selecao` (por ocorrência, sem comprados). Isso
 * fazia a mesma pergunta devolver números diferentes — e a seleção do briefing
 * subestimava a compra (AB-51).
 *
 * Agora existe um cálculo só, com filtro opcional de ocorrências (data +
 * serviço). O intervalo de datas continua sendo o caminho legado; a seleção
 * explícita é o caminho do fluxo "Revisar datas e serviços".
 */

export type OcorrenciaSelecionada = { data: string; servico: string; cardapioId?: string };

export type Necessidade = {
  insumoId: string;
  insumoNome: string;
  unidade: string;
  necessario: number;
  disponivel: number;
  comprar: number; retirado?:number; pendente?:number;
  /** Quanto do necessário vem de item comprado de fornecedor. */
  comprados: number;
  /** Taxonomia do insumo (cadastro vence; senão, nome). */
  categoria: string | null;
  subcategoria: string | null;
};

export type DiaNecessidade = {
  cardapioId?: string;
  data: string;
  servico: string;
  ocupacao: number;
  adultosEquivalentes: number;
  menu: string;
};

export type ResultadoNecessidade = {
  dias: DiaNecessidade[];
  necessidades: Necessidade[];
  avisos: string[];
};

export type OpcoesNecessidade = {
  dataInicio?: string;
  dataFim?: string;
  /** Seleção explícita: quando presente, só estes pares entram no cálculo. */
  ocorrencias?: OcorrenciaSelecionada[];
};

type Tx = Parameters<Parameters<typeof withTenantTx>[1]>[0];

export type DadosNecessidade = {
  baixas?: Parameters<typeof conciliarRetiradas>[0];
  menus: Array<typeof abCardapiosTable.$inferSelect & {agendaDia?:AgendaPersistida|null}>;
  previsoes: Array<Pick<typeof abBriffingPrevisoesTable.$inferSelect,"data"|"servico"|"ocupacao"|"adultosEquivalentes">>;
  itens: Array<typeof abCardapioItensTable.$inferSelect>;
  fichas: Array<Pick<typeof abFichasTecnicasTable.$inferSelect, "id">>;
  insumos: Array<typeof abFichaInsumosTable.$inferSelect>;
  saldos: Array<typeof abEstoqueInsumosTable.$inferSelect>;
  matrizes: Array<Pick<typeof abCardapioMatrizesTable.$inferSelect, "id"|"servico">>;
  comprados: Array<typeof abCardapioMatrizItensTable.$inferSelect>;
  catalogo: Array<Pick<typeof insumosTable.$inferSelect, "id"|"nome"|"unidade"|"categoria"|"subcategoria">>;
};

function intervalo(opcoes: OpcoesNecessidade): { inicio: string; fim: string } | null {
  const datas = (opcoes.ocorrencias ?? []).map((item) => item.data).sort();
  const inicio = opcoes.dataInicio ?? datas[0] ?? "";
  const fim = opcoes.dataFim ?? datas.at(-1) ?? "";
  return inicio && fim ? { inicio, fim } : null;
}

/** Carrega tudo que o cálculo precisa, já filtrado pelo intervalo. */
export async function carregarDadosNecessidade(
  tx: Tx,
  tenantId: string,
  inicio: string,
  fim: string,
): Promise<DadosNecessidade> {
  const menus = await tx
    .select(camposCardapio)
    .from(abCardapiosTable)
    .where(and(
      eq(abCardapiosTable.tenantId, tenantId),
      eq(abCardapiosTable.ativo, true),
      gte(abCardapiosTable.data, inicio),
      lte(abCardapiosTable.data, fim),
    ))
    .orderBy(asc(abCardapiosTable.data), asc(abCardapiosTable.servico));

  const salvas = await tx
    .select()
    .from(abBriffingPrevisoesTable)
    .where(and(
      eq(abBriffingPrevisoesTable.tenantId, tenantId),
      gte(abBriffingPrevisoesTable.data, inicio),
      lte(abBriffingPrevisoesTable.data, fim),
    ));
  // Uma agenda importada pode não ter um briefing salvo. Buscar a ocupação em lote.
  const hoje = new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
  const fontes = salvas.map(({data,servico,ocupacao,adultosEquivalentes}) =>
    ({data,servico,ocupacao,adultosEquivalentes}));
  const cobertas = new Set(fontes.map(p=>p.data+"|"+p.servico));
  if (usaOcupacaoDoDia(tx,tenantId)) {
    for (const {data,servico,agendaDia} of menus) {
      const chave = data+"|"+servico;
      if (data>=hoje && agendaDia?.origemImportacao && doHotel(servico) && !cobertas.has(chave)) {
        fontes.push({data,servico,ocupacao:0,adultosEquivalentes:null});
        cobertas.add(chave);
      }
    }
  }
  const previsoes = await alinharPrevisoes(tx, tenantId, fontes);

  const menuIds = menus.map((menu) => menu.id);
  const itens = menuIds.length
    ? await tx.select().from(abCardapioItensTable).where(and(
        eq(abCardapioItensTable.tenantId, tenantId),
        inArray(abCardapioItensTable.cardapioId, menuIds),
      ))
    : [];
  const fichaIds = [...new Set(itens.map((item) => item.fichaId))];
  const fichas = fichaIds.length
    ? await tx.select({ id: abFichasTecnicasTable.id }).from(abFichasTecnicasTable).where(and(
        eq(abFichasTecnicasTable.tenantId, tenantId),
        inArray(abFichasTecnicasTable.id, fichaIds),
      ))
    : [];
  const insumos = fichaIds.length
    ? await tx.select().from(abFichaInsumosTable).where(and(
        eq(abFichaInsumosTable.tenantId, tenantId),
        inArray(abFichaInsumosTable.fichaId, fichaIds),
      ))
    : [];
  const saldos = await tx.select().from(abEstoqueInsumosTable).where(eq(abEstoqueInsumosTable.tenantId, tenantId));

  // Comprados de fornecedor: matriz confirmada + previsão do dia dão a
  // quantidade a comprar, exatamente como no planejamento por ficha.
  const matrizes = await tx
    .select({id:abCardapioMatrizesTable.id,servico:abCardapioMatrizesTable.servico})
    .from(abCardapioMatrizesTable)
    .where(and(
      eq(abCardapioMatrizesTable.tenantId, tenantId),
      eq(abCardapioMatrizesTable.finalidadeConfirmada, true),
      eq(abCardapioMatrizesTable.status, "confirmada"),
    ))
    .orderBy(sql`${abCardapioMatrizesTable.createdAt} DESC`);
  const matrizPorServico = new Map<string, (typeof matrizes)[number]>();
  for (const matriz of matrizes) if (!matrizPorServico.has(matriz.servico)) matrizPorServico.set(matriz.servico, matriz);
  const matrizIds = [...matrizPorServico.values()].map((matriz) => matriz.id);
  const comprados = matrizIds.length
    ? await tx.select().from(abCardapioMatrizItensTable).where(and(
        eq(abCardapioMatrizItensTable.tenantId, tenantId),
        inArray(abCardapioMatrizItensTable.matrizId, matrizIds),
        eq(abCardapioMatrizItensTable.comprado, true),
      ))
    : [];
  // Os preços e pesos de referência não participam da apuração de quantidades.
  const catalogo = await tx.select({
    id:insumosTable.id, nome:insumosTable.nome, unidade:insumosTable.unidade,
    categoria: insumosTable.categoria,
    subcategoria: sql<string | null>`to_jsonb(${insumosTable}.*) ->> 'subcategoria'`,
  }).from(insumosTable).where(eq(insumosTable.tenantId, tenantId));

  const r=abRequisicoesTable;
  // Em instalações anteriores à migração de destino não existem baixas vinculadas.
  // Não referenciar colunas ausentes, nem deduzir destino pela data da retirada.
  const destino = await tx.execute(sql`select count(*) = 2 as ok from information_schema.columns
    where table_schema='public' and table_name='ab_requisicoes'
    and column_name in ('data_servico','servico_destino')`);
  const baixas = destino.rows[0]?.ok === true ? await tx.select({
    id:r.id,dataServico:r.dataServico,servicoDestino:r.servicoDestino,insumoId:r.insumoId,
    unidadeBase:r.unidadeBase,quantidadeBase:r.quantidadeBase,status:r.status,baixaAplicadaEm:r.baixaAplicadaEm
  }).from(r).where(and(eq(r.tenantId,tenantId),eq(r.status,"entregue"),
    gte(r.dataServico,inicio),lte(r.dataServico,fim))) : undefined;
  return { menus, previsoes, itens, fichas, insumos, saldos, matrizes, comprados, catalogo, baixas };
}

/**
 * Cálculo puro. Recebe as linhas já carregadas — testável sem banco.
 */
export function calcularNecessidade(
  dados: DadosNecessidade,
  opcoes: OpcoesNecessidade = {},
): ResultadoNecessidade {
  const { menus, previsoes, itens, fichas, insumos, saldos, matrizes, comprados, catalogo } = dados;

  const chaves = opcoes.ocorrencias
    ? new Set(opcoes.ocorrencias.map((item) => `${item.data}|${item.servico}`))
    : null;
  if (chaves && chaves.size === 0) {
    return { dias: [], necessidades: [], avisos: ["Nenhuma ocorrência selecionada."] };
  }

  const matrizPorServico = new Map<string, (typeof matrizes)[number]>();
  for (const matriz of matrizes) if (!matrizPorServico.has(matriz.servico)) matrizPorServico.set(matriz.servico, matriz);
  const catalogoPorId = new Map(catalogo.map((item) => [item.id, item]));

  const porFicha = new Map(fichas.map((ficha) => [ficha.id, ficha]));
  const insumosPorFicha = new Map<string, typeof insumos>();
  for (const insumo of insumos) {
    const lista = insumosPorFicha.get(insumo.fichaId) ?? [];
    lista.push(insumo);
    insumosPorFicha.set(insumo.fichaId, lista);
  }
  const retirar=conciliarRetiradas((dados.baixas??[]).flatMap(b=>{
    const unidade = catalogoPorId.get(b.insumoId)?.unidade ?? b.unidadeBase;
    const qtd = quantidadeNaUnidadeDoInsumo(Number(b.quantidadeBase),b.unidadeBase,unidade);
    return qtd !== null && qtd > 0 ? [{...b,unidadeBase:unidade,quantidadeBase:String(qtd)}] : [];
  }));
  const porServico = new Map(previsoes.map(p=>[p.data+"|"+p.servico,p]));
  const contagem = new Map<string,number>();
  for (const m of menus) {
    const chave = m.data+"|"+m.servico;
    contagem.set(chave,(contagem.get(chave)??0)+1);
  }
  const hoje = new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo"}).format(new Date());
  const saldoPorInsumo = new Map<string, number>();
  for (const saldo of saldos) {
    saldoPorInsumo.set(saldo.insumoId, (saldoPorInsumo.get(saldo.insumoId) ?? 0) + Number(saldo.quantidade));
  }

  const acumulado = new Map<string, Necessidade>();
  const dias: DiaNecessidade[] = [];
  let menusSemPrevisao = 0;
  const avisosFicha = new Set<string>();

  for (const menu of menus) {
    if (opcoes.ocorrencias && !opcoes.ocorrencias.some(o =>
      o.data === menu.data && o.servico === menu.servico &&
      (!o.cardapioId || (menu.agendaDia && o.cardapioId === menu.id)))) continue;

    const chaveServico = menu.data+"|"+menu.servico;
    const usarOficial = menu.agendaDia?.origemImportacao && doHotel(menu.servico) && menu.data>=hoje;
    const previsao = menu.agendaDia && !usarOficial
      ? {ocupacao:Math.ceil(menu.agendaDia.base),adultosEquivalentes:menu.agendaDia.base}
      : porServico.get(chaveServico);
    if (!previsao || previsao.ocupacao <= 0) {
      menusSemPrevisao += 1;
      continue;
    }
    const itensMenu = itens.filter((item) => item.cardapioId === menu.id);
    const baseProducao = previsao.adultosEquivalentes == null ? previsao.ocupacao : Number(previsao.adultosEquivalentes);
    dias.push({ ...(menu.agendaDia ? {cardapioId:menu.id} : {}), adultosEquivalentes: baseProducao, data: menu.data, servico: menu.servico, ocupacao: previsao.ocupacao, menu: menu.nome });

    for (const item of itensMenu) {
      const ficha = porFicha.get(item.fichaId);
      if (!ficha) continue;
      // A quantidade por porção da ficha já representa o insumo necessário.
      // Não inferir peso pronto pelo maior ingrediente (mistura g e ml).
      const listaFicha = insumosPorFicha.get(ficha.id) ?? [];
      const rateado = item.categoria==="proteina" || item.categoria==="acompanhamento";
      const fator = Number(item.porcoesPorPax) * (rateado && item.percentualRateio!=null ? Number(item.percentualRateio)/100 : 1);
      if (!Number.isFinite(fator) || fator <= 0) continue;
      for (const insumo of listaFicha) {
        const quantidade = Number(insumo.quantidadePorPorcao) * fator * baseProducao * (Number(insumo.fatorCorrecao) || 1);
        const cadastro=insumo.insumoId ? catalogoPorId.get(insumo.insumoId) : undefined;
        const unidade=cadastro?.unidade ?? insumo.unidadeBase;
        const consumo=unidade===insumo.unidadeBase ? quantidade : quantidadeNaUnidadeDoInsumo(quantidade,insumo.unidadeBase,unidade);
        if (consumo===null) {
          avisosFicha.add(insumo.insumoNome+" com unidade incompatível na ficha. Confira a compra.");
          continue;
        }
        const chave = `${insumo.insumoId ?? insumo.insumoNome}|${unidade}`;
        const atual: Necessidade = acumulado.get(chave) ?? {
          insumoId: insumo.insumoId ?? insumo.insumoNome,
          insumoNome: insumo.insumoNome,
          unidade,
          necessario: 0,
          disponivel: insumo.insumoId ? saldoPorInsumo.get(insumo.insumoId) ?? 0 : 0,
          comprar: 0,
          comprados: 0, categoria:null, subcategoria:null,
        };
        if(insumo.insumoId && contagem.get(chaveServico)===1){
          atual.retirado=(atual.retirado??0)+retirar(menu.data,menu.servico,insumo.insumoId,unidade,consumo);
        }
        atual.necessario += consumo;
        acumulado.set(chave, atual);
      }
    }
  }

  const avisosComprados: string[] = [];
  for (const previsao of previsoes) {
    if (previsao.ocupacao <= 0) continue;
    if (opcoes.ocorrencias && !opcoes.ocorrencias.some(o =>
      !o.cardapioId && o.data === previsao.data && o.servico === previsao.servico)) continue;

    if(menus.some(m=>m.agendaDia&&m.data===previsao.data&&m.servico===previsao.servico))continue;
    const matriz = matrizPorServico.get(previsao.servico);
    if (!matriz) continue;
    const base = previsao.adultosEquivalentes == null ? previsao.ocupacao : Number(previsao.adultosEquivalentes);
    const dia = diaSemanaISO(previsao.data);
    for (const item of comprados.filter((linha) => linha.matrizId === matriz.id)) {
      if (item.ativo === false) continue;
      if (item.diaSemana !== null && item.diaSemana !== dia) continue;
      const quantidade = quantidadeComprada(base, item.quantidadePorPax === null ? null : Number(item.quantidadePorPax));
      if (quantidade === null || quantidade <= 0) {
        avisosComprados.push(`${previsao.data} · ${previsao.servico}: ${item.item} sem porção por hóspede — fora da compra.`);
        continue;
      }
      const insumo = item.insumoId ? catalogoPorId.get(item.insumoId) : undefined;
      if (!insumo) {
        avisosComprados.push(`${previsao.data} · ${previsao.servico}: ${item.item} sem insumo no catálogo — fora da compra.`);
        continue;
      }
      const quantidadeBase = quantidadeNaUnidadeDoInsumo(quantidade, item.medida, insumo.unidade);
      if (quantidadeBase === null) {
        avisosComprados.push(`${previsao.data} · ${previsao.servico}: ${item.item} com unidade incompatível (${item.medida} × ${insumo.unidade}) — fora da compra.`);
        continue;
      }
      const chave = `${insumo.id}|${insumo.unidade}`;
      const atual: Necessidade = acumulado.get(chave) ?? {
        insumoId: insumo.id,
        insumoNome: insumo.nome,
        unidade: insumo.unidade,
        necessario: 0,
        disponivel: saldoPorInsumo.get(insumo.id) ?? 0,
        comprar: 0,
        comprados: 0, categoria:null, subcategoria:null,
      };
      atual.retirado=(atual.retirado??0)+retirar(previsao.data,previsao.servico,insumo.id,insumo.unidade,quantidadeBase);
      atual.necessario += quantidadeBase;
      atual.comprados += quantidadeBase;
      acumulado.set(chave, atual);
    }
  }

  const necessidades = [...acumulado.values()].map((item) => {
    const cadastro = catalogoPorId.get(item.insumoId);
    const classificacao = classificarInsumo(item.insumoNome, cadastro?.categoria, cadastro?.subcategoria);
    return {
      ...item,
      categoria: classificacao?.categoria ?? null,
      subcategoria: classificacao?.subcategoria ?? null,
      necessario: Number(item.necessario.toFixed(3)),
      retirado: Number((item.retirado??0).toFixed(3)),
      pendente: Number(Math.max(0,item.necessario-(item.retirado??0)).toFixed(3)),
      disponivel: Number(item.disponivel.toFixed(3)),
      comprar: Number(Math.max(0, item.necessario - (item.retirado??0) - item.disponivel).toFixed(3)),
      comprados: Number((item.comprados ?? 0).toFixed(3)),
    };
  }).sort((a, b) => a.insumoNome.localeCompare(b.insumoNome));

  const avisos = [
    "Gramaturas de categoria não aplicadas: rendimento final das fichas precisa ser validado.",
    ...avisosFicha,
    ...avisosComprados,
  ];
  if (menusSemPrevisao > 0) {
    avisos.push(`${menusSemPrevisao} cardápio(s) sem previsão de público confirmada — fora do cálculo.`);
  }
  if (chaves && dias.length === 0) {
    avisos.push("Nenhuma das ocorrências selecionadas tem cardápio e previsão confirmada.");
  }

  return { dias, necessidades, avisos };
}

/** Porta de entrada: carrega no tenant e calcula. */
export async function calcularNecessidadeDoPeriodo(
  tx: Tx,
  tenantId: string,
  opcoes: OpcoesNecessidade = {},
): Promise<ResultadoNecessidade> {
  const faixa = intervalo(opcoes);
  if (!faixa) {
    return { dias: [], necessidades: [], avisos: ["Nenhuma ocorrência selecionada."] };
  }
  const dados = await carregarDadosNecessidade(tx, tenantId, faixa.inicio, faixa.fim);
  const resultado = calcularNecessidade(dados, opcoes);
  if (!dados.baixas) resultado.avisos.push("Vínculo das retiradas indisponível. Confira as baixas antes de comprar.");
  return resultado;
}

// A chave de repetição protege a tentativa. Este limite também cobre dois
// operadores com chaves diferentes para o mesmo destino.
export async function limiteRetirada(tx:Tx,tenantId:string,data:string,servico:string,insumoId:string,unidade:string,comPedidos:boolean) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${JSON.stringify([tenantId,data,servico,insumoId])},0))`);
  const dados=await carregarDadosNecessidade(tx,tenantId,data,data);
  if (!dados.baixas || dados.menus.filter(m=>m.servico===servico).length>1) return null;
  const plano=calcularNecessidade(dados,{ocorrencias:[{data,servico}]});
  const item=plano.necessidades.find(i=>i.insumoId===insumoId);
  if(!item || item.pendente==null) return null;
  const saldo=quantidadeNaUnidadeDoInsumo(item.pendente,item.unidade,unidade);
  if(saldo==null || !comPedidos)return saldo;
  const r=abRequisicoesTable;
  const abertos=await tx.select({q:r.quantidadeBase,u:r.unidadeBase}).from(r).where(and(
    eq(r.tenantId,tenantId),eq(r.dataServico,data),eq(r.servicoDestino,servico),
    eq(r.insumoId,insumoId),inArray(r.status,["pendente","aprovada"])));
  let disponivel=saldo;
  for(const pedido of abertos){
    const q=quantidadeNaUnidadeDoInsumo(Number(pedido.q),pedido.u,unidade);
    if(q==null)return null;
    disponivel-=q;
  }
  return Math.max(0,Number(disponivel.toFixed(4)));
}
