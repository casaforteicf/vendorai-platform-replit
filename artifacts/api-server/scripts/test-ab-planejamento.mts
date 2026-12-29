// Teste isolado. Requer @electric-sql/pglite 0.6.4 e tsx. Usa apenas tabelas locais em memória.
process.env.DATABASE_URL = "postgresql://localhost:5432/vendorai_ci";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { getTableColumns, getTableName } from "drizzle-orm";
const schema = await import("@workspace/db");
import assert from "node:assert/strict";
const { calcularNecessidadeDoPeriodo, limiteRetirada } =
  await import("../src/lib/ab/necessidade-planejamento.ts");
const pg = new PGlite(),
  db = drizzle(pg);
for (const key of [
  "abCardapiosTable",
  "abBriffingPrevisoesTable",
  "abCardapioItensTable",
  "abFichasTecnicasTable",
  "abFichaInsumosTable",
  "abEstoqueInsumosTable",
  "abCardapioMatrizesTable",
  "abCardapioMatrizItensTable",
  "insumosTable",
  "abRequisicoesTable",
]) {
  const table = schema[key],
    name = getTableName(table);
  const columns = Object.values(getTableColumns(table)).filter(
    (c) =>
      ![
        "programacao",
        "matriz_serie_id",
        "agenda_dia",
        "data_servico",
        "servico_destino",
        "chave_pedido",
      ].includes(c.name),
  );
  await pg.exec(
    'create table "' +
      name +
      '" (' +
      columns.map((c) => '"' + c.name + '" ' + c.getSQLType()).join(",") +
      ")",
  );
}
const filtro = { dataInicio: "2026-12-28", dataFim: "2027-01-03" };
const calc = (t) => calcularNecessidadeDoPeriodo(db, t, filtro);
assert.deepEqual((await calc("t1")).necessidades, []);
console.log("OK legacy empty");
await pg.exec(`insert into ab_cardapios(id,tenant_id,data,servico,ativo,nome) values('m','t1','2027-01-01','almoco',true,'Almoço');
insert into ab_briffing_previsoes(tenant_id,data,servico,ocupacao,adultos_equivalentes) values('t1','2027-01-01','almoco',150,125);
insert into ab_cardapio_itens(tenant_id,cardapio_id,ficha_id,porcoes_por_pax) values('t1','m','f',1);
insert into ab_fichas_tecnicas(tenant_id,id,nome) values('t1','f','Maminha');
insert into ab_ficha_insumos(tenant_id,ficha_id,insumo_id,insumo_nome,unidade_base,quantidade_por_porcao,fator_correcao) values('t1','f','i','Maminha','g',96,1);
insert into insumos(tenant_id,id,nome,unidade) values('t1','i','Maminha','kg');
insert into ab_estoque_insumos(tenant_id,insumo_id,quantidade) values('t1','i',5),('t2','i',100);`);
assert.equal((await calc("t1")).necessidades[0].comprar, 7);
assert.deepEqual((await calc("t2")).necessidades, []);
console.log("OK legacy populated / tenant separation");
await pg.exec(`alter table ab_requisicoes add column data_servico date, add column servico_destino text;
insert into ab_requisicoes(tenant_id,id,data_servico,servico_destino,insumo_id,unidade_base,quantidade_base,status,baixa_aplicada_em) values('t1','r','2027-01-01','almoco','i','g',4000,'entregue','2026-12-31'),('t2','r2','2027-01-01','almoco','i','g',6000,'entregue','2026-12-31');`);
for (let i = 0; i < 2; i++)
  assert.equal((await calc("t1")).necessidades[0].comprar, 3);
console.log("OK linked withdrawal 12-4-5=3 / repeated");
const limite = (abertos) =>
  db.transaction((tx) =>
    limiteRetirada(tx, "t1", "2027-01-01", "almoco", "i", "g", abertos),
  );
assert.equal(await limite(true), 8000);
await pg.exec(
  `insert into ab_requisicoes(tenant_id,id,data_servico,servico_destino,insumo_id,unidade_base,quantidade_base,status) values('t1','p','2027-01-01','almoco','i','g',3500,'pendente')`,
);
assert.equal(await limite(true), 4500);
assert.equal(await limite(false), 8000);
assert.equal((await calc("t1")).necessidades[0].comprar, 3);
await pg.exec(
  "update ab_briffing_previsoes set adultos_equivalentes=25 where tenant_id='t1'",
);
assert.equal(await limite(false), 0);
console.log("OK pending request / recalculated after reduced occupancy");
await pg.close();
