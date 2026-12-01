/**
 * Mock da API de A&B para testar `curar-fichas.mjs` sem tocar em produção.
 * Cobre: lista, delete, patch de ficha e preview/confirmar de importação.
 */
import http from "node:http";

const fichas = [];
let seq = 0;
const nova = (nome) => {
  seq += 1;
  const f = { id: `f${seq}`, nome, rendimentoPorcoes: "1", modoPreparo: null, ativo: true, insumos: [] };
  fichas.push(f);
  return f;
};

[
  "ABÓBORA REFOGADA",
  "Abóbora Refogada",
  "ABÓBRINHA",
  "ABOBRINHA",
  "ALFACE",
  "Alface",
  "ARROZ",
  "Arroz Branco",
  "TOMATE",
  "MOLHO DE TOMATE",
  "ARMAZENAR",
  "ARMAZENAR EM POTINHOS PARA O QUIOSQUE",
  "ARMAZENAR PARA O BUFFET DO REFEITÓRIO DO DIA SEGUINTE",
  "SEPARAR EM SACOS PARA SUCO NA COPA",
  "LIXO",
  "GUARDAR PARA A JANTA",
  "SALADAS",
  "REFEITÓRIO",
  "QUIOSQUE",
  "CONFEITARIA- SAINDUICHE NATURAL",
  "COLOCAR EM EMBALAGENS DE PLASTICO PARA O QUIOSQUE",
  "BOLINHO DONA SOELI",
  "SOBRECOXA",
  "SOBRECOXA COM MEL E SHOYU",
].forEach(nova);

// uma ficha "suspeita" que já tem insumo: nunca pode ser apagada
const protegida = nova("GUARDAR SOBRA DE FEIJOADA");
protegida.insumos = [{ id: "i1", insumoNome: "Feijão", unidadeBase: "g", quantidadePorPorcao: "50" }];

const json = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const p = url.pathname;

  if (!req.headers.authorization?.startsWith("Bearer ")) return json(res, 401, { error: "Sem token" });

  let corpo = "";
  for await (const chunk of req) corpo += chunk;
  const body = corpo ? JSON.parse(corpo) : {};

  const mFicha = p.match(/^\/api\/tenants\/[^/]+\/ab\/fichas-tecnicas\/([^/]+)$/);
  if (p.endsWith("/ab/fichas-tecnicas") && req.method === "GET") {
    return json(res, 200, { fichas });
  }
  if (mFicha && req.method === "DELETE") {
    const i = fichas.findIndex((f) => f.id === mFicha[1]);
    if (i < 0) return json(res, 404, { error: "não encontrada" });
    if (fichas[i].insumos.length > 0) return json(res, 422, { error: "ficha com insumo" });
    fichas.splice(i, 1);
    res.writeHead(204);
    return res.end();
  }
  if (mFicha && req.method === "PATCH") {
    const f = fichas.find((x) => x.id === mFicha[1]);
    if (!f) return json(res, 404, { error: "não encontrada" });
    if (body.nome) f.nome = body.nome;
    return json(res, 200, f);
  }
  if (p.endsWith("/restaurante/importacoes/preview")) {
    const texto = Buffer.from(body.base64 ?? "", "base64").toString("utf8");
    const linhas = texto.split(/\r?\n/).filter(Boolean);
    const mapa = new Map();
    for (const linha of linhas.slice(1)) {
      const [nome, rend, ing, qtd, un] = linha.split(";").map((c) => c.replace(/^"|"$/g, ""));
      if (!nome || !ing) continue;
      const k = nome.trim().toLowerCase();
      const receita = mapa.get(k) ?? { nome, rendimentoPorcoes: Number(rend) || 1, modoPreparo: "", insumos: [] };
      receita.insumos.push({ nome: ing, unidade: un, quantidadePorPorcao: Number(qtd), fatorCorrecao: 1 });
      mapa.set(k, receita);
    }
    const itens = [...mapa.values()];
    return json(res, 200, { tipo: "receitas", formato: "csv", itens, avisos: [], origem: "heuristica" });
  }
  if (p.endsWith("/restaurante/importacoes/confirmar")) {
    const r = { criados: 0, atualizados: 0, fichasCriadas: 0, insumosCriados: 0, erros: [] };
    for (const receita of body.itens ?? []) {
      const existente = fichas.find((f) => f.nome.trim().toLowerCase() === receita.nome.trim().toLowerCase());
      const alvo = existente ?? nova(receita.nome);
      alvo.rendimentoPorcoes = String(receita.rendimentoPorcoes);
      alvo.insumos = receita.insumos.map((i, n) => ({
        id: `i-${alvo.id}-${n}`,
        insumoNome: i.nome,
        unidadeBase: i.unidade,
        quantidadePorPorcao: String(Number((i.quantidadePorPorcao / receita.rendimentoPorcoes).toFixed(4))),
      }));
      if (existente) r.atualizados += 1; else { r.criados += 1; r.fichasCriadas += 1; }
      r.insumosCriados += receita.insumos.length;
    }
    return json(res, 200, r);
  }
  return json(res, 404, { error: "rota não mockada", p });
});

server.listen(Number(process.env.PORT ?? 4599), "127.0.0.1", () => {
  console.log("READY", server.address().port);
});
