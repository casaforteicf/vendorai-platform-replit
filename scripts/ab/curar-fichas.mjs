#!/usr/bin/env node
/**
 * AB-FICHAS — curadoria das fichas técnicas (importar lote + limpar lista).
 *
 * Roda contra a API de produção com um token de sessão de administrador do hotel.
 * Nada é apagado sem `--apply`, e todo apply grava backup antes de tocar no banco.
 *
 * Uso:
 *   node scripts/ab/curar-fichas.mjs --token "$TOKEN" --tenant "$TENANT"            # só analisa
 *   node scripts/ab/curar-fichas.mjs --token ... --tenant ... --apply              # importa + limpa
 *   node scripts/ab/curar-fichas.mjs --token ... --tenant ... --only clean --apply # só limpeza
 *   node scripts/ab/curar-fichas.mjs --token ... --tenant ... --only import        # só o lote 1
 *
 * Opções:
 *   --base <url>     raiz da API (default: https://app.appvendorai.com)
 *   --csv <arquivo>  CSV do lote 1 (default: docs/entregas/AB-FICHAS-20261201/fichas-tecnicas-aj.csv)
 *   --out <dir>      pasta de saída (default: .work/fichas-out)
 *   --renames <json> mapa { "nome antigo": "nome novo" } para renomear depois
 */

import fs from "node:fs";
import path from "node:path";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, arg, i, all) => {
    if (arg.startsWith("--")) {
      const chave = arg.slice(2);
      const proximo = all[i + 1];
      acc.push([chave, proximo && !proximo.startsWith("--") ? proximo : true]);
    }
    return acc;
  }, []),
);

const TOKEN = typeof args.token === "string" ? args.token : process.env.VENDORAI_TOKEN;
const TENANT = typeof args.tenant === "string" ? args.tenant : process.env.VENDORAI_TENANT;
const BASE = (typeof args.base === "string" ? args.base : "https://app.appvendorai.com").replace(/\/+$/, "");
const CSV = typeof args.csv === "string" ? args.csv : "docs/entregas/AB-FICHAS-20261201/fichas-tecnicas-aj.csv";
const OUT = typeof args.out === "string" ? args.out : ".work/fichas-out";
const APPLY = args.apply === true;
const ONLY = typeof args.only === "string" ? args.only : "all";
const RENAMES = typeof args.renames === "string" ? args.renames : null;

if (!TOKEN || !TENANT) {
  console.error("Faltam --token e/ou --tenant (ou VENDORAI_TOKEN / VENDORAI_TENANT).");
  process.exit(1);
}

fs.mkdirSync(OUT, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");

const api = (sufixo, init = {}) =>
  fetch(`${BASE}/api/tenants/${encodeURIComponent(TENANT)}${sufixo}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });

const fichasUrl = "/ab/fichas-tecnicas";

async function listarFichas() {
  const r = await api(fichasUrl, { cache: "no-store" });
  if (!r.ok) throw new Error(`GET fichas ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const { fichas } = await r.json();
  return fichas;
}

/* ───────────────────────── classificação ───────────────────────── */

const norm = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();

const INSTRUCAO = /^(ARMAZENAR|GUARDAR|SEPARAR|COLOCAR|LIXO|APROVEITAR|RESERVAR|DEIXAR|GRATINAR|SERVIR|BATER|PASSAR|LEVAR|RETIRAR|EMBALAR|ETIQUETAR|DISTRIBUIR|MONTAR|PREPARAR|FAZER|SE COZIDA|SE SOBRAR|BOLINHO\s*-|O QUE FAZER|ITENS?|SOBRA|RENDER)\b/i;
const CONTEXTO = /(PARA O QUIOSQUE|PARA A JANTA|PARA O BUFFET|DIA SEGUINTE|NO JANTAR|NO ALMO[CÇ]O|PARA A CONFEITARIA|PARA A COPA|EM SACOS|EM POTINHOS|EM EMBALAGENS)/i;
const SECAO_PREFIXO = /^(CONFEITARIA|QUIOSQUE|COPA|COZINHA|REFEITORIO|SALADAS?)\s*-\s*/i;
const ROTULOS = new Set([
  "SALADAS", "REFEITORIO", "PROTEINA", "ACOMPANHAMENTO", "ACOMPANHAMENTO 1",
  "ACOMPANHAMENTO 2", "TIPO", "QUANTIDADE", "ENTRADA", "SOBREMESA",
  "QUIOSQUE", "CONFEITARIA", "COPA", "COZINHA", "JANTA", "ALMOCO",
]);

const temInsumo = (f) => (Array.isArray(f.insumos) ? f.insumos.length : 0) > 0;

export function classificar(fichas) {
  const naoPrato = [];
  const grupos = new Map();

  for (const f of fichas) {
    const nome = String(f.nome ?? "").trim();
    const chave = norm(nome);
    if (ROTULOS.has(chave)) { naoPrato.push({ ficha: f, motivo: "rótulo de seção" }); continue; }
    if (SECAO_PREFIXO.test(nome)) { naoPrato.push({ ficha: f, motivo: "prefixo de seção no nome" }); continue; }
    if (INSTRUCAO.test(nome)) { naoPrato.push({ ficha: f, motivo: "instrução de preparo/armazenamento" }); continue; }
    if (CONTEXTO.test(nome)) { naoPrato.push({ ficha: f, motivo: "destino/armazenamento" }); continue; }
    if (nome.endsWith(":")) { naoPrato.push({ ficha: f, motivo: "cabeçalho" }); continue; }
    if (chave.length < 3) { naoPrato.push({ ficha: f, motivo: "nome inválido" }); continue; }
    if (!grupos.has(chave)) grupos.set(chave, []);
    grupos.get(chave).push(f);
  }

  const duplicatas = [];
  for (const [chave, itens] of grupos) {
    if (itens.length < 2) continue;
    const caixaAlta = (n) => (n === n.toUpperCase() ? 0 : 1);
    itens.sort(
      (a, b) =>
        Number(temInsumo(b)) - Number(temInsumo(a)) ||
        caixaAlta(a.nome) - caixaAlta(b.nome) ||
        a.nome.localeCompare(b.nome, "pt-BR"),
    );
    duplicatas.push({ chave, manter: itens[0], remover: itens.slice(1) });
  }

  const revisar = [];
  const chaves = [...grupos.keys()];
  for (let i = 0; i < chaves.length; i += 1) {
    for (let j = i + 1; j < chaves.length; j += 1) {
      const a = chaves[i].split(" ");
      const b = chaves[j].split(" ");
      if (a.length === b.length) continue;
      const [curto, longo] = a.length < b.length ? [a, b] : [b, a];
      if (curto.every((t) => longo.includes(t)) && longo.length - curto.length <= 4) {
        revisar.push({ menor: a.length < b.length ? chaves[i] : chaves[j], maior: a.length < b.length ? chaves[j] : chaves[i] });
      }
    }
  }

  return { naoPrato, duplicatas, revisar };
}

/* ───────────────────────── importação ───────────────────────── */

async function importarLote(csvPath) {
  if (!fs.existsSync(csvPath)) throw new Error(`CSV não encontrado: ${csvPath}`);
  const base64 = fs.readFileSync(csvPath).toString("base64");
  const preview = await api("/restaurante/importacoes/preview", {
    method: "POST",
    body: JSON.stringify({ tipo: "receitas", filename: path.basename(csvPath), base64 }),
  });
  if (!preview.ok) throw new Error(`preview ${preview.status}: ${(await preview.text()).slice(0, 400)}`);
  const dados = await preview.json();
  const itens = dados.itens ?? [];
  const resumo = {
    arquivo: path.basename(csvPath),
    formato: dados.formato,
    receitas: itens.length,
    insumos: itens.reduce((n, i) => n + (i.insumos?.length ?? 0), 0),
    avisos: dados.avisos?.length ?? 0,
  };
  console.log("preview:", resumo);
  if (!APPLY) return { ...resumo, aplicado: false };

  const confirma = await api("/restaurante/importacoes/confirmar", {
    method: "POST",
    body: JSON.stringify({ tipo: "receitas", criarInsumosFaltantes: true, itens }),
  });
  const texto = await confirma.text();
  if (!confirma.ok) throw new Error(`confirmar ${confirma.status}: ${texto.slice(0, 400)}`);
  const resultado = JSON.parse(texto || "{}");
  console.log("importação:", resultado);
  return { ...resumo, aplicado: true, resultado };
}

/* ───────────────────────── limpeza ───────────────────────── */

async function apagarFichas(ids) {
  let ok = 0;
  const falhas = [];
  for (const id of ids) {
    const r = await api(`${fichasUrl}/${id}`, { method: "DELETE" });
    if (r.ok || r.status === 204) ok += 1;
    else falhas.push(`${id}:${r.status}`);
  }
  return { ok, falhas };
}

async function renomear(mapa) {
  const fichas = await listarFichas();
  const porNome = new Map(fichas.map((f) => [norm(f.nome), f]));
  const feitos = [];
  const falhas = [];
  for (const [de, para] of Object.entries(mapa)) {
    const alvo = porNome.get(norm(de));
    if (!alvo) { falhas.push(`${de}: não encontrada`); continue; }
    const r = await api(`${fichasUrl}/${alvo.id}`, { method: "PATCH", body: JSON.stringify({ nome: para }) });
    if (r.ok) feitos.push(`${de} → ${para}`);
    else falhas.push(`${de}: ${r.status}`);
  }
  return { feitos, falhas };
}

/* ───────────────────────── main ───────────────────────── */

const relatorio = { quando: new Date().toISOString(), base: BASE, tenant: TENANT, apply: APPLY, only: ONLY };

try {
  const antes = await listarFichas();
  relatorio.antes = {
    total: antes.length,
    comInsumo: antes.filter(temInsumo).length,
    semInsumo: antes.filter((f) => !temInsumo(f)).length,
  };
  console.log("fichas antes:", relatorio.antes);
  fs.writeFileSync(path.join(OUT, `backup-${stamp}.json`), JSON.stringify(antes, null, 1));

  if (ONLY === "all" || ONLY === "import") {
    relatorio.importacao = await importarLote(CSV);
    if (APPLY) await new Promise((r) => setTimeout(r, 1500));
  }

  if (ONLY === "all" || ONLY === "clean") {
    const fichas = await listarFichas();
    const { naoPrato, duplicatas, revisar } = classificar(fichas);
    const apagaveis = naoPrato.filter((n) => !temInsumo(n.ficha));
    const protegidas = naoPrato.filter((n) => temInsumo(n.ficha));

    relatorio.classificacao = {
      total: fichas.length,
      naoPrato: naoPrato.length,
      naoPratoApagavel: apagaveis.length,
      naoPratoProtegido: protegidas.length,
      gruposDuplicados: duplicatas.length,
      duplicatasRemoviveis: duplicatas.reduce((n, d) => n + d.remover.length, 0),
      parecidos: revisar.length,
    };
    console.log("classificação:", relatorio.classificacao);
    console.table(apagaveis.map((a) => ({ nome: a.ficha.nome, motivo: a.motivo })));
    console.table(duplicatas.map((d) => ({
      manter: d.manter.nome,
      remover: d.remover.map((r) => r.nome).join(" | "),
    })));

    fs.writeFileSync(
      path.join(OUT, `plano-${stamp}.json`),
      JSON.stringify({
        naoPrato: apagaveis.map((a) => ({ id: a.ficha.id, nome: a.ficha.nome, motivo: a.motivo })),
        protegidas: protegidas.map((a) => ({ id: a.ficha.id, nome: a.ficha.nome, insumos: a.ficha.insumos.length })),
        duplicatas: duplicatas.map((d) => ({
          manter: { id: d.manter.id, nome: d.manter.nome },
          remover: d.remover.map((r) => ({ id: r.id, nome: r.nome })),
        })),
        revisar,
      }, null, 1),
    );

    if (APPLY) {
      const ids = [
        ...apagaveis.map((a) => a.ficha.id),
        ...duplicatas.flatMap((d) => d.remover.map((r) => r.id)),
      ];
      console.log(`apagando ${ids.length} fichas...`);
      relatorio.remocao = await apagarFichas(ids);
      console.log("remoção:", relatorio.remocao);
    }
  }

  if (RENAMES) {
    const mapa = JSON.parse(fs.readFileSync(RENAMES, "utf8"));
    relatorio.renomes = APPLY ? await renomear(mapa) : { previsto: Object.keys(mapa).length };
    console.log("renomes:", relatorio.renomes);
  }

  const depois = await listarFichas();
  relatorio.depois = {
    total: depois.length,
    comInsumo: depois.filter(temInsumo).length,
    semInsumo: depois.filter((f) => !temInsumo(f)).length,
  };
  console.log("fichas depois:", relatorio.depois);

  fs.writeFileSync(path.join(OUT, `relatorio-${stamp}.json`), JSON.stringify(relatorio, null, 1));
  console.log(`relatório: ${path.join(OUT, `relatorio-${stamp}.json`)}`);
  if (!APPLY) console.log("\nMODO ANÁLISE (sem --apply): nada foi alterado.");
} catch (erro) {
  console.error("FALHOU:", erro instanceof Error ? erro.message : erro);
  fs.writeFileSync(path.join(OUT, `erro-${stamp}.json`), JSON.stringify({ erro: String(erro), relatorio }, null, 1));
  process.exit(1);
}
