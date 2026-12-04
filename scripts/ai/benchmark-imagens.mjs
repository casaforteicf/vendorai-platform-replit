#!/usr/bin/env node
/**
 * Benchmark cego de modelos de imagem.
 *
 * Gera o MESMO briefing em vários modelos, salva as imagens e monta um HTML
 * onde o avaliador escolhe sem saber qual modelo produziu o quê. Serve para
 * decidir o default por vertical com evidência, não com opinião.
 *
 * Uso (precisa de REPLICATE_API_TOKEN; OPENAI_API_KEY é opcional):
 *
 *   node scripts/ai/benchmark-imagens.mjs --casos casos.json --saida .work/benchmark
 *
 * `casos.json`: [{ "id": "janela-sala", "prompt": "...", "aspectRatio": "4:5" }]
 * Sem `--casos`, usa um conjunto padrão de vitrine (janela/esquadria de PVC).
 *
 * Saída: <saida>/<caso>/<modelo>.png, <saida>/key.json (gabarito) e
 * <saida>/index.html (comparação cega, uma letra por modelo).
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, arg, i, all) => {
    if (arg.startsWith("--")) {
      const proximo = all[i + 1];
      acc.push([arg.slice(2), proximo && !proximo.startsWith("--") ? proximo : true]);
    }
    return acc;
  }, []),
);

const SAIDA = typeof args.saida === "string" ? args.saida : ".work/benchmark";
const CASOS = typeof args.casos === "string" ? args.casos : null;
const REPLICATE = process.env.REPLICATE_API_TOKEN;

const MODELOS = (typeof args.modelos === "string" ? args.modelos.split(",") : [
  "black-forest-labs/flux-schnell",
  "black-forest-labs/flux-1.1-pro",
  "black-forest-labs/flux-1.1-pro-ultra",
]).map((slug) => slug.trim()).filter(Boolean);

const CASOS_PADRAO = [
  {
    id: "janela-sala",
    aspectRatio: "4:5",
    prompt:
      "Fotografia publicitária de uma janela maxim-ar de PVC branco instalada em sala de estar clara e minimalista, luz natural de fim de tarde, móveis neutros, piso de madeira clara, acabamento impecável, sem texto, sem marca d'água, foco no caixilho e na vista externa",
  },
  {
    id: "esquadria-fachada",
    aspectRatio: "1:1",
    prompt:
      "Fotografia arquitetônica de fachada residencial contemporânea com esquadrias de PVC preto, linhas limpas, jardim frontal, céu azul suave, horário dourado, sem pessoas, sem texto, sem marca d'água",
  },
  {
    id: "detalhe-instalacao",
    aspectRatio: "4:5",
    prompt:
      "Close fotográfico do canto de uma janela de PVC com vedação e ferragem visíveis, iluminação de estúdio suave, fundo neutro, textura do material em evidência, qualidade de catálogo, sem texto, sem marca d'água",
  },
];

if (!REPLICATE) {
  console.error("Falta REPLICATE_API_TOKEN (é o provedor de imagem hoje).");
  process.exit(1);
}

const casos = CASOS && fs.existsSync(CASOS)
  ? JSON.parse(fs.readFileSync(CASOS, "utf8"))
  : CASOS_PADRAO;

const dormir = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

async function gerar(slug, prompt, aspectRatio) {
  const headers = { Authorization: `Token ${REPLICATE}` };
  const criar = await fetch(`https://api.replicate.com/v1/models/${slug}/predictions`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json", Prefer: "wait=60" },
    body: JSON.stringify({ input: { prompt, aspect_ratio: aspectRatio, output_format: "png", output_quality: 100 } }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!criar.ok) throw new Error(`${slug}: ${criar.status} ${(await criar.text()).slice(0, 160)}`);
  let previsao = await criar.json();
  for (let i = 0; i < 40 && !["succeeded", "failed", "canceled"].includes(previsao.status); i += 1) {
    await dormir(3000);
    previsao = await (await fetch(`https://api.replicate.com/v1/predictions/${previsao.id}`, { headers })).json();
  }
  if (previsao.status !== "succeeded") throw new Error(`${slug}: ${previsao.error ?? previsao.status}`);
  const url = Array.isArray(previsao.output) ? previsao.output[0] : previsao.output;
  if (typeof url !== "string" || !url) throw new Error(`${slug}: sem output`);
  return { url, segundos: previsao.metrics?.predict_time ?? null };
}

function letras(n) {
  return Array.from({ length: n }, (_, i) => String.fromCharCode(65 + i));
}

fs.mkdirSync(SAIDA, { recursive: true });
const gabarito = { geradoEm: new Date().toISOString(), casos: [] };

for (const caso of casos) {
  const pasta = path.join(SAIDA, caso.id);
  fs.mkdirSync(pasta, { recursive: true });
  const ordem = [...MODELOS].sort(() => crypto.randomInt(0, 2) - 0.5);
  const marcadores = letras(ordem.length);
  const linhas = [];

  for (let i = 0; i < ordem.length; i += 1) {
    const slug = ordem[i];
    const rotulo = marcadores[i];
    const inicio = Date.now();
    try {
      const { url, segundos } = await gerar(slug, caso.prompt, caso.aspectRatio ?? "1:1");
      const arquivo = path.join(pasta, `${rotulo}.png`);
      const binario = Buffer.from(await (await fetch(url)).arrayBuffer());
      fs.writeFileSync(arquivo, binario);
      linhas.push({ rotulo, arquivo: `${caso.id}/${rotulo}.png`, modelo: slug, ok: true, segundos: segundos ?? (Date.now() - inicio) / 1000 });
      console.log(`✓ ${caso.id} · ${rotulo} (${slug})`);
    } catch (erro) {
      linhas.push({ rotulo, modelo: slug, ok: false, erro: String(erro).slice(0, 200) });
      console.error(`✗ ${caso.id} · ${rotulo} (${slug}): ${String(erro).slice(0, 160)}`);
    }
  }

  gabarito.casos.push({ id: caso.id, prompt: caso.prompt, aspectRatio: caso.aspectRatio ?? "1:1", itens: linhas });
}

fs.writeFileSync(path.join(SAIDA, "key.json"), JSON.stringify(gabarito, null, 1));

const html = [
  "<!doctype html><meta charset='utf-8'><title>Benchmark de imagem</title>",
  "<style>body{font-family:system-ui;margin:24px;background:#0f1115;color:#e8eaf0}",
  "section{margin-bottom:40px}h2{font-size:16px}p{color:#98a1b2;font-size:13px}",
  ".grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px}",
  "figure{margin:0;background:#171a21;border:1px solid #252a34;border-radius:10px;padding:10px}",
  "img{width:100%;border-radius:6px;display:block}figcaption{font-size:12px;color:#98a1b2;margin-top:8px}",
  "</style><h1>Benchmark de imagem</h1>",
  "<p>Escolha a melhor peça de cada caso sem saber o modelo. O gabarito está em key.json.</p>",
  ...gabarito.casos.map((caso) => [
    `<section><h2>${caso.id}</h2><p>${caso.prompt.slice(0, 220)}…</p><div class='grid'>`,
    ...caso.itens.filter((i) => i.ok).map((i) =>
      `<figure><img src='${i.arquivo}' alt='${i.rotulo}' loading='lazy'><figcaption>${i.rotulo}</figcaption></figure>`),
    "</div></section>",
  ].join("")),
].join("\n");

fs.writeFileSync(path.join(SAIDA, "index.html"), html);
console.log(`\nPronto: ${path.join(SAIDA, "index.html")} · gabarito em ${path.join(SAIDA, "key.json")}`);
