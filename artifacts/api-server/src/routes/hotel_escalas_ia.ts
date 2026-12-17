import { Router, type IRouter } from "express";
import { z } from "zod/v4";
import { callOpenAI, AiGatewayError } from "../lib/ai-gateway.js";

/**
 * Composição inteligente de equipe (A&B).
 *
 * O motor determinístico do frontend calcula três alternativas válidas
 * (econômica, balanceada e reforçada). Esta rota envia apenas um resumo
 * estruturado ao modelo, que escolhe entre essas alternativas e explica a
 * decisão. Nenhuma ação operacional é criada pela IA: o validador abaixo
 * aceita somente cenários previamente calculados e setores conhecidos.
 */

const router: IRouter = Router();

const CENARIOS = ["economico", "balanceado", "reforcado"] as const;
const RISCOS = ["baixo", "medio", "alto"] as const;

const acaoSchema = z.object({
  nome: z.string().trim().min(1).max(200),
  grupo: z.number().int().min(0).max(50),
  motivo: z.string().trim().max(800),
  valor: z.number().finite().min(0).max(10_000_000),
  tipo: z.enum(["folga", "extra"]).optional(),
});

const setorSchema = z.object({
  setor: z.string().trim().min(1).max(80),
  necessarios: z.number().int().min(0).max(1000),
  disponiveis: z.number().int().min(0).max(1000),
  faltam: z.number().int().min(0).max(1000),
  antes: z.number().finite().min(0).max(100_000_000),
  depois: z.number().finite().min(0).max(100_000_000),
});

const cenarioSchema = z.object({
  id: z.enum(CENARIOS),
  nome: z.string().trim().min(1).max(80),
  descricao: z.string().trim().max(500),
  custoAdicional: z.number().finite().min(0).max(10_000_000),
  custoExtras: z.number().finite().min(0).max(10_000_000),
  descoberto: z.number().finite().min(0).max(100_000_000),
  cobertura: z.number().finite().min(0).max(100),
  risco: z.enum(RISCOS),
  faltas: z.array(z.number().int().min(0).max(1000)).max(20),
  acoes: z.array(acaoSchema).max(400),
  setores: z.array(setorSchema).max(20),
});

const corpoSchema = z.object({
  data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  hoje: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  hora: z.string().regex(/^\d{2}:\d{2}$/),
  simulacaoPax: z.number().int().min(0).max(100_000).optional(),
  cenarioSelecionado: z.union([z.enum(CENARIOS), z.literal("auto")]).optional(),
  mensagem: z.string().trim().max(600).optional(),
  historico: z.array(z.object({
    papel: z.enum(["user", "assistant"]),
    texto: z.string().trim().max(2000),
  })).max(12).optional(),
  contexto: z.object({
    rotuloDia: z.string().trim().max(40),
    pax: z.number().int().min(0).max(100_000),
    morning: z.number().int().min(0).max(100_000),
    grupos: z.array(z.object({
      grupo: z.string().trim().max(60),
      janela: z.string().trim().max(30),
      meta: z.number().int().min(0).max(1000),
      presentes: z.number().int().min(0).max(1000),
      faltam: z.number().int().min(0).max(1000),
    })).max(20),
    colaboradores: z.array(z.object({
      nome: z.string().trim().min(1).max(160),
      cargo: z.string().trim().max(160),
      setor: z.string().trim().max(80),
      turno: z.string().trim().max(20),
      regime: z.string().trim().max(40),
      presente: z.boolean(),
    })).max(500),
    extrasDisponiveis: z.array(z.object({
      nome: z.string().trim().min(1).max(160),
      cargo: z.string().trim().max(160),
      grupos: z.array(z.string().trim().max(60)).max(20),
    })).max(500),
    resumoMes: z.object({
      extrasRealizados: z.number().int().min(0).max(100_000),
      extrasAgendados: z.number().int().min(0).max(100_000),
      extrasEmAberto: z.number().int().min(0).max(100_000),
      extrasPendentes: z.number().int().min(0).max(100_000),
      custoRealizado: z.number().finite().min(0).max(100_000_000),
      custoContratado: z.number().finite().min(0).max(100_000_000),
      custoEstimado: z.number().finite().min(0).max(100_000_000),
      custoProjecao: z.number().finite().min(0).max(100_000_000),
    }).optional(),
    alertasMes: z.array(z.string().trim().max(500)).max(40).optional(),
    cenarios: z.array(cenarioSchema).min(1).max(3),
  }),
}).strict();

const analiseSchema = z.object({
  cenarioRecomendado: z.union([z.enum(CENARIOS), z.literal("manter")]),
  titulo: z.string().trim().min(1).max(160),
  resumo: z.string().trim().min(1).max(1500),
  justificativa: z.string().trim().max(2500),
  risco: z.enum(RISCOS),
  porSetor: z.array(z.object({
    setor: z.string().trim().min(1).max(80),
    situacao: z.string().trim().max(200),
    explicacao: z.string().trim().max(1000),
  })).max(20),
  alternativas: z.array(z.object({
    cenario: z.enum(CENARIOS),
    quandoUsar: z.string().trim().max(400),
    impacto: z.string().trim().max(500),
  })).max(3),
  resposta: z.string().trim().max(2500).default(""),
});

type Corpo = z.infer<typeof corpoSchema>;
type Cenario = Corpo["contexto"]["cenarios"][number];
type Analise = z.infer<typeof analiseSchema>;

function allowed(req: Express.Request, tenantId: string): boolean {
  const u = req.user;
  return !!(
    u?.sub &&
    u.tenantId === tenantId &&
    u.actorType !== "ai" &&
    u.actorType !== "system"
  );
}

function textoAcao(a: Cenario["acoes"][number]): string {
  const valor = a.valor > 0 ? ` (R$ ${a.valor.toFixed(2)} adicionais)` : " (sem diária adicional)";
  return `${a.nome}: ${a.motivo}${valor}`;
}

function resumirCenario(c: Cenario): Record<string, unknown> {
  return {
    id: c.id,
    nome: c.nome,
    descricao: c.descricao,
    custoAdicional: c.custoAdicional,
    custoExtrasNoDia: c.custoExtras,
    vagasRestantes: c.faltas.reduce((a, b) => a + b, 0),
    minutosDescobertos: c.descoberto,
    coberturaPct: Number(c.cobertura.toFixed(1)),
    risco: c.risco,
    setores: c.setores,
    acoes: c.acoes.map((a) => ({ nome: a.nome, grupo: a.grupo, motivo: a.motivo, valor: a.valor, tipo: a.tipo })),
  };
}

function sistemaPrompt(): string {
  return [
    "Você é a Vendi IA, gestora de escalas do módulo A&B de um hotel.",
    "Seu papel é escolher entre cenários já calculados por um motor determinístico e explicar a decisão.",
    "",
    "REGRAS OBRIGATÓRIAS:",
    "1. Responda sempre em português do Brasil.",
    "2. Use exclusivamente os dados recebidos no JSON de contexto. Não invente nomes, custos, horários, escalas ou disponibilidade.",
    "3. A única decisão operacional permitida é indicar um dos cenários existentes (economico, balanceado, reforcado) ou 'manter'.",
    "4. Nunca crie, altere ou proponha ações fora dos cenários recebidos.",
    "5. Falta de cobertura em um setor NUNCA pode ser compensada pela sobra de outro setor.",
    "6. Se o usuário perguntar algo sem dados suficientes, diga isso claramente e não complete com suposições.",
    "7. Explique a escolha de forma curta, prática e voltada para o gestor da operação.",
    "8. Em 'resposta', escreva uma resposta direta à solicitação atual. No primeiro clique (sem mensagem), resuma a recomendação.",
    "9. Quando houver simulacaoPax, deixe explícito que o número é uma simulação e que nada foi aplicado à escala.",
    "10. Para perguntas sobre custos do mês, use resumoMes e informe a projeção sem inventar valores.",
    "",
    "FORMATO DE SAÍDA: retorne SOMENTE um JSON válido, sem markdown, com estas chaves:",
    "{",
    '  "cenarioRecomendado": "economico | balanceado | reforcado | manter",',
    '  "titulo": "título curto",',
    '  "resumo": "resumo da recomendação",',
    '  "justificativa": "por que este cenário",',
    '  "risco": "baixo | medio | alto",',
    '  "porSetor": [{"setor":"Cozinha","situacao":"...","explicacao":"..."}],',
    '  "alternativas": [{"cenario":"economico","quandoUsar":"...","impacto":"..."}],',
    '  "resposta": "resposta direta ao usuário"',
    "}",
  ].join("\n");
}

function mensagemContexto(body: Corpo, cenario: Cenario): string {
  return JSON.stringify({
    data: body.data,
    hoje: body.hoje,
    hora: body.hora,
    ...(body.simulacaoPax !== undefined ? { simulacaoPax: body.simulacaoPax } : {}),
    cenarioSelecionado: cenario.id,
    contexto: {
      rotuloDia: body.contexto.rotuloDia,
      pax: body.contexto.pax,
      morning: body.contexto.morning,
      grupos: body.contexto.grupos,
      colaboradores: body.contexto.colaboradores,
      extrasDisponiveis: body.contexto.extrasDisponiveis,
      resumoMes: body.contexto.resumoMes,
      alertasMes: body.contexto.alertasMes,
      cenarios: body.contexto.cenarios.map(resumirCenario),
    },
  }, null, 2);
}

function escolherFallback(body: Corpo): Cenario {
  const cenarios = body.contexto.cenarios;
  const texto = (body.mensagem ?? "").toLowerCase();
  if (texto.includes("refor")) {
    const alvo = cenarios.find((c) => c.id === "reforcado");
    if (alvo) return alvo;
  }
  if (texto.includes("econom") || texto.includes("custo") || texto.includes("reduz") || texto.includes("barat")) {
    const alvo = cenarios.find((c) => c.id === "economico");
    if (alvo) return alvo;
  }
  if (texto.includes("equilibr") || texto.includes("descans") || texto.includes("balance")) {
    const alvo = cenarios.find((c) => c.id === "balanceado");
    if (alvo) return alvo;
  }
  const pesos: Record<string, number> = { baixo: 0, medio: 1, alto: 2 };
  return [...cenarios].sort((a, b) => {
    const va = a.faltas.reduce((n, x) => n + x, 0);
    const vb = b.faltas.reduce((n, x) => n + x, 0);
    return va - vb || (pesos[a.risco] ?? 9) - (pesos[b.risco] ?? 9) || a.custoAdicional - b.custoAdicional;
  })[0]!;
}

function analiseFallback(body: Corpo, motivo: string): Analise {
  const cenario = escolherFallback(body);
  const vagas = cenario.faltas.reduce((a, b) => a + b, 0);
  const setores = cenario.setores.map((s) => ({
    setor: s.setor,
    situacao: s.faltam > 0 ? `Faltam ${s.faltam}` : `Coberto (${s.disponiveis}/${s.necessarios})`,
    explicacao: s.faltam > 0
      ? "O motor não encontrou troca de folga nem extra habilitado disponível para esta vaga."
      : s.disponiveis > s.necessarios
        ? `Meta atendida com ${s.disponiveis - s.necessarios} pessoa(s) de margem.`
        : "Meta atendida sem sobra.",
  }));
  const resposta = body.mensagem
    ? `Analisei a pergunta com os dados atuais. ${vagas === 0 ? "Os cenários disponíveis cobrem as metas do dia." : `Ainda restam ${vagas} vaga(s) sem cobertura.`} ${cenario.descricao}`
    : `Recomendo o cenário ${cenario.nome}. ${cenario.descricao}`;
  return {
    cenarioRecomendado: cenario.id,
    titulo: `Cenário ${cenario.nome}`,
    resumo: cenario.descricao,
    justificativa: `Escolha automática do motor: ${vagas === 0 ? "cobertura completa" : `${vagas} vaga(s) restante(s)`}, risco ${cenario.risco} e custo adicional de R$ ${cenario.custoAdicional.toFixed(2)}.`,
    risco: cenario.risco,
    porSetor: setores,
    alternativas: body.contexto.cenarios.map((c) => ({
      cenario: c.id,
      quandoUsar: c.descricao,
      impacto: `Custo adicional R$ ${c.custoAdicional.toFixed(2)} · cobertura ${c.cobertura.toFixed(1)}% · risco ${c.risco}`,
    })),
    resposta,
  };
}

function extrairJson(texto: string): unknown {
  const limpo = texto.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try { return JSON.parse(limpo); } catch { /* tenta extrair o primeiro objeto */ }
  const inicio = limpo.indexOf("{");
  const fim = limpo.lastIndexOf("}");
  if (inicio >= 0 && fim > inicio) return JSON.parse(limpo.slice(inicio, fim + 1));
  throw new Error("Resposta da IA não contém JSON válido");
}

function validarAnalise(analise: Analise, body: Corpo, cenarioSelecionado: Cenario): { analise: Analise; usouFallback: boolean } {
  const existentes = new Set(body.contexto.cenarios.map((c) => c.id));
  if (analise.cenarioRecomendado !== "manter" && !existentes.has(analise.cenarioRecomendado as Cenario["id"])) {
    return { analise: analiseFallback(body, "Cenário inválido"), usouFallback: true };
  }
  const recomendado = analise.cenarioRecomendado;
  const escolhido = recomendado === "manter" ? cenarioSelecionado : body.contexto.cenarios.find((c) => c.id === recomendado)!;
  const setoresValidos = new Set(escolhido.setores.map((s) => s.setor));
  const porSetor = analise.porSetor.filter((s) => setoresValidos.has(s.setor));
  for (const setor of escolhido.setores) {
    if (!porSetor.some((s) => s.setor === setor.setor)) {
      porSetor.push({
        setor: setor.setor,
        situacao: setor.faltam > 0 ? `Faltam ${setor.faltam}` : `Coberto (${setor.disponiveis}/${setor.necessarios})`,
        explicacao: setor.faltam > 0 ? "Há vaga sem cobertura neste cenário." : "Meta atendida neste cenário.",
      });
    }
  }
  const alternativas = analise.alternativas.filter((a) => existentes.has(a.cenario));
  return {
    analise: {
      ...analise,
      cenarioRecomendado: recomendado,
      risco: escolhido.risco,
      porSetor,
      alternativas: alternativas.length ? alternativas : body.contexto.cenarios.map((c) => ({
        cenario: c.id,
        quandoUsar: c.descricao,
        impacto: `Custo adicional R$ ${c.custoAdicional.toFixed(2)} · cobertura ${c.cobertura.toFixed(1)}% · risco ${c.risco}`,
      })),
    },
    usouFallback: false,
  };
}

router.post("/tenants/:tenantId/hotelaria/escalas/ia/composicao", async (req, res) => {
  const tenantId = String(req.params.tenantId);
  if (!allowed(req, tenantId)) return res.status(403).json({ error: "Forbidden" });
  const parsed = corpoSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(422).json({
      error: "Dados inválidos para a análise de equipe",
      fields: parsed.error.issues.slice(0, 12).map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  const body = parsed.data;
  const cenarioSelecionado = body.contexto.cenarios.find((c) => c.id === body.cenarioSelecionado)
    ?? escolherFallback(body);

  const historico = (body.historico ?? []).map((m) => ({
    role: m.papel === "assistant" ? "assistant" as const : "user" as const,
    content: m.texto,
  }));
  const pergunta = body.mensagem
    ? `Solicitação atual do gestor: ${body.mensagem}`
    : "Solicitação atual: analise os cenários e recomende o melhor para a operação de hoje.";

  try {
    const resposta = await callOpenAI(tenantId, "intelligence_analysis", [
      { role: "system", content: sistemaPrompt() },
      ...historico,
      { role: "user", content: `${pergunta}\n\nCONTEXTO (dados reais):\n${mensagemContexto(body, cenarioSelecionado)}` },
    ], {
      temperature: 0.2,
      maxTokens: 1600,
      responseFormat: { type: "json_object" },
      log: req.log,
      commercialUsage: { metricKey: "ai_assist" },
    });
    let analise: Analise;
    try {
      analise = analiseSchema.parse(extrairJson(resposta.content));
    } catch (erro) {
      const fallback = analiseFallback(body, "Resposta da IA inválida");
      return res.json({ analise: fallback, iaDisponivel: false, aviso: "A IA retornou uma resposta inválida; exibindo a análise determinística do motor." });
    }
    const validada = validarAnalise(analise, body, cenarioSelecionado);
    return res.json({
      analise: validada.analise,
      iaDisponivel: !validada.usouFallback,
      ...(validada.usouFallback ? { aviso: "A IA sugeriu um cenário inexistente; exibindo a análise determinística do motor." } : {}),
      uso: { inputTokens: resposta.inputTokens, outputTokens: resposta.outputTokens, custoUsd: resposta.costUsd },
    });
  } catch (erro) {
    if (erro instanceof AiGatewayError && (erro.status === 402 || erro.status === 429)) {
      return res.status(erro.status).json({ error: erro.message });
    }
    req.log?.error({ tenantId, erro }, "hotel-escalas-ia: falha na chamada de IA");
    return res.json({
      analise: analiseFallback(body, "IA indisponível"),
      iaDisponivel: false,
      aviso: "A IA está indisponível no momento; exibindo a análise determinística do motor.",
    });
  }
});

export default router;
