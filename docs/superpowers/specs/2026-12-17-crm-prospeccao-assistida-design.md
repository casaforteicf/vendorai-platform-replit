# CRM-PROSPECCAO-ASSISTIDA-01 — próximo passo coerente, pesquisa e primeiro contato assistido

- **Lote:** CRM-PROSPECCAO-ASSISTIDA-01
- **Versão da spec:** 1.0
- **Módulo:** CRM (Prospector, leads/negócios, Central de Trabalho, agent tasks, enriquecimento)
- **Origem:** print da Central de Trabalho em 17/12/2026, no tenant **Aj Termas Iraí**, com a dúvida do dono sobre o que fazer depois de prospectar. Em 17/12 o dono escolheu a abordagem **A** (corrigir o fluxo clássico, sem migrar para `prospects`) e o escopo **P0 + P1**.
- **Status:** spec para revisão. Nenhum código de implementação deste lote foi alterado ainda.

## 1. Problema e contexto

O lead **Esitur Agencia de Viagens e Turismo** (`cb104d92-b8fb-4663-8368-f97c6d78669d`) foi importado pelo Prospector/Google Places e apareceu na Central de Trabalho com:

- segmento `mercadoSegmento` vazio → o enriquecimento leu **“geral”**;
- dossiê de prospecção com **1 evidência** (`google_presence`) e gate exigindo 2;
- score **25** contra `auto_dispatch_threshold` **80**;
- bloqueios `segmento_nao_identificado`, `evidencias_insuficientes` e `score_abaixo_do_threshold`;
- tarefa **“Completar qualificação do prospect”** vencendo em 24h, com `responsavel_id` vazio;
- nenhum WhatsApp conectado no tenant, nenhum e-mail no lead e nenhuma conversa;
- “próxima melhor ação” genérica (“Completar a qualificação...”) e uma mensagem que só pergunta quem decide.

A configuração do tenant dizia `setor = "agências de viagens"`, cidade **Santa Catarina**, modo **assisted**, canal permitido **whatsapp**, `qualification_threshold = 70` e `auto_dispatch_threshold = 80`. Essa configuração foi gravada um minuto antes da importação, mas o lead ficou “geral”.

### Causa no código

1. `POST /prospector/enrich` (importação manual) cria o lead sem `mercadoSegmento`, sem `assignedTo` e sem o contexto da busca. O segmento só chegava depois, por uma chamada separada de tags (`POST /prospector/leads/:leadId/tags`), em corrida com o job `jobs/leadEnrichment.ts`.
2. `jobs/leadEnrichment.ts` aproveita de `prospector_config` apenas `auto_dispatch_threshold`. O playbook vem exclusivamente de `tenant_agent_configs.parametros.prospectorPlaybook`, que não existe no tenant; por isso o dossiê registra `tenantPlaybook` genérico (`Empresa / B2B / solução da empresa`).
3. A tarefa automática nasce com `responsavelId: lead.assignedTo`; como o lead não tem dono, a tarefa nasce órfã, mesmo o negócio `35a49802-07a3-4db8-89a8-bdb743aacb91` estando com o usuário `11a3cbab-02ba-413d-b311-6a1042bb88e0`.
4. O botão **Aprovar e executar** aparece mesmo quando o gate não passou e quando não há canal. O envio de WhatsApp pode falhar em `executeTaskAction` (sem conexão) e o frontend não trata corretamente o status `erro`, podendo mostrar sucesso.
5. O tenant usa o fluxo clássico: `prospects` tem **0** linhas e a base de leads tem **2** leads de origem `prospector`. A esteira nova de prospects não está em uso aqui.
6. O Prospector tem um agente de configuração próprio (`AgentGuidedSetup.tsx`), inclui um playbook completo (identidade, oferta, persona, âncora, diagnóstico, próximo passo), mas o tenant não tem esse playbook preenchido. O playbook padrão é genérico e research-first; ele não conhece a oferta de parceria com agências.

O lead tem telefone, não tem e-mail, e o tenant não tem conexão WhatsApp (nem `whatsapp_connections` ativa, nem Evolution/Meta em `agent_configs`).

## 2. Objetivo

Para leads de **cold prospect** do fluxo clássico, tornar o próximo passo:

- **coerente**: usa o setor/cidade/personas/canais/limiares configurados e o playbook do tenant;
- **atribuído**: tarefa e abordagem sempre com responsável;
- **explícito e seguro**: a ficha mostra o que falta, qual o próximo passo e qual canal está realmente disponível; o envio automático não acontece sem gate, playbook e canal;
- **executável**: o responsável pode pesquisar e recalcular a qualificação, e fazer o primeiro contato assistido (WhatsApp conectado, WhatsApp manual via `wa.me`, ou ligação), registrando o resultado e o follow-up.

## 3. Não-objetivos

- Migrar leads clássicos para a esteira `prospects`, duplicar/mover dados ou mudar a jornada de leads já existentes.
- Criar nova tabela, migration ou coluna obrigatória.
- Novo provedor de WhatsApp, e-mail ou Instagram; envio automático de e-mail/Instagram; cobrança ou serviço pago novo.
- Sobrescrever cadastro do lead com dados de busca sem revisão humana.
- Backfill massivo de leads antigos. A correção do lead piloto será feita pela ação assistida, com registro.
- Mudar o fluxo de propostas, fechamento, negociação, contratos ou a etapa de pipeline da empresa.
- Fazer o agente vender/propor na primeira mensagem. O Prospector continua **research-first**: pesquisa, entende, confirma e só depois conecta oferta/próximo passo.

## 4. Decisões de produto

1. **Fluxo clássico.** Este lote trabalha em `leads`/`deals`/`activities`/`agent_tasks`; `prospects` não é alterado.
2. **Setor efetivo.** O segmento passa a ser resolvido com precedência explícita (seção 6) e não depende mais de uma chamada de tags posterior ao job.
3. **Playbook é obrigatório para envio automático.** Sem playbook configurado (ou com oferta vazia), o envio automático/assistido por agente fica bloqueado e a UI mostra “Configurar abordagem do Prospector”. O contato manual continua disponível com aviso.
4. **Gate de qualidade.** O envio automático de WhatsApp para cold prospect exige: qualidade pronta, playbook configurado, canal permitido e conectado, dentro da janela e dos limites configurados, sem supressão do lead. Em modo `assisted`, a aprovação humana continua sendo um clique explícito na ficha.
5. **Canal manual.** Telefone e WhatsApp manual (`wa.me`) são ações humanas e ficam disponíveis para quem tem acesso de escrita ao lead, inclusive com o gate pendente. A UI avisa sobre o gate e sobre a janela de contato; quando o gate está pendente, exige confirmação explícita. O contato manual não dispara mensagem pelo servidor.
6. **Canais deste lote.** WhatsApp (agente) e telefone/WhatsApp manual. E-mail e Instagram ficam fora; a UI não deve prometer envio por eles.
7. **Nada de avanço automático de etapa.** O resultado do contato atualiza respostas e próxima ação; a transição de etapa continua no botão **Avançar atendimento** existente.
8. **P0 e P1.** P0 entrega contexto, dono, gate/canal e UI de bloqueio. P1 entrega pesquisa/recalculo, sugestão de playbook e primeiro contato assistido. P1 depende de P0.

## 5. Arquitetura

Novos módulos no backend, pequenos e com responsabilidade única:

| Módulo | Responsabilidade |
| --- | --- |
| `artifacts/api-server/src/services/prospecting-context.ts` | Resolver o setor efetivo, a configuração runtime do tenant, o playbook (configurado ou não) e a sugestão de playbook. Não grava. |
| `artifacts/api-server/src/services/cold-prospect-readiness.ts` | Avaliar a qualificação com o mesmo critério do job, montar bloqueios e disponibilidade de canais. Puro/reutilizável. |
| `artifacts/api-server/src/services/cold-prospect-tasks.ts` | Sincronizar, de forma idempotente, as atividades de qualificação/próximo passo, dono e conclusão. |
| `artifacts/api-server/src/services/cold-prospect-first-contact.ts` | Preparar e executar o primeiro contato (agente/manual) e registrar o resultado. |

Consumidores existentes que passam a usar os módulos:

- `routes/prospector.ts` (importação manual, tags, job de enriquecimento);
- `jobs/leadEnrichment.ts` (segmento efetivo, playbook, gate, tarefas);
- `jobs/prospectorQueue.ts` (contexto/atribuição compartilhados, sem mudar o pipeline de prospects);
- `services/sdrService.ts` (gate/canal/playbook no primeiro approach);
- `routes/agent_tasks.ts` (revalidar gate/canal na aprovação/execução de cold prospect);
- novo `routes/cold_prospect.ts` (próximo passo, recálculo e primeiro contato); `routes/leads.ts` mantém `/leads/:id/enrich` e é reutilizado sem mudar o contrato;
- `services/omnichannel.ts` (helper de disponibilidade de canal que espelha o caminho real de envio).

Frontend:

- hook compartilhado `useLeadNextStep(tenantId, leadId, dealId)` com React Query;
- `ColdProspectNextStepCard`, `ColdProspectPlaybookDialog`, `ColdProspectFirstContactDialog`, `ColdProspectContactResultDialog`;
- integração em `LeadWorkspace.tsx`, `LeadDetail.tsx` e `LeadServiceJourney.tsx` apenas para cold prospects;
- **não** duplicar o diálogo de cadastro/enriquecimento: “Pesquisar agora” reutiliza o diálogo existente de edição do lead, que já tem “Buscar dados”, e adiciona o recálculo após salvar.

## 6. Modelo de dados e regras

### Sem migration

Usar os campos existentes:

- `leads.mercadoSegmento`, `leads.assignedTo`, `leads.metadata`, `leads.enrichmentData`, `leads.propensityScore`, `leads.proximaAcao`;
- `leads.metadata.coldProspectDossier`, `prospector_nichos`, `prospector_localidades`, `setor`, `cidade`, `tags`;
- `prospector_config.*`;
- `tenant_agent_configs.parametros.prospectorPlaybook`;
- `activities` (com marcas em `origem`/`origemTemplateKey`), `agent_tasks`, `deals.respostasEtapas`.

### 6.1 Setor efetivo

Precedência (o primeiro preenchido e diferente de “geral” vence):

1. `lead.mercadoSegmento` (valor explícito, não genérico);
2. `lead.metadata.setor`;
3. `lead.metadata.prospector_nichos[0]` (tags gravadas pela busca/importação);
4. `prospector_config.setor` da linha ativa compatível com a cidade/nicho do lead (se única; se houver múltiplas, a que tiver `targetSegments` compatível; senão a primeira ativa);
5. `geral`.

O resolver devolve `{ value, source }`. `source` é usado no diagnóstico/telemetria, não deve aparecer como jargão na UI.

A importação manual recebe o contexto da busca (`segmento`, `localidade`) e grava `mercadoSegmento` + metadata no **mesmo insert** do lead, antes de chamar o job de enriquecimento. A chamada de tags continua existindo, mas deixa de ser a única fonte do segmento.

### 6.2 Configuração runtime

Reutilizar `services/cold-prospecting-config.ts` para:

- `coldProspectingMode`: `off | assisted | autonomous`;
- `allowedSolutions`, `targetSegments`, `targetPersonas`, `allowedChannels`;
- janela de contato, timezone, limite por 7 dias;
- `qualificationThreshold`, `meetingReadinessThreshold`;
- `conversionCriteria`.

O gate de primeiro contato usa:

- `autoDispatchThreshold` para o score de disparo (como o job já faz);
- `qualificationThreshold` para a conversão/qualificação exibida ao operador;
- `allowedChannels` para canais automáticos;
- a janela e o limite para envios automáticos.

Se não houver `prospector_config`, ou o modo for `off`, o painel novo não se aplica (`applicable=false`) e o comportamento atual permanece.

### 6.3 Playbook

`prospecting-context.ts` expõe:

```ts
type ResolvedProspectingPlaybook = {
  configured: boolean;
  source: "tenant_agent_config" | "suggestion" | "none";
  playbook: ProspectorPlaybook; // resolveProspectorPlaybook(playbook, segmento, metadata)
  offer: string | null;
  nextStepOffer: string | null;
};
```

`configured` é `true` quando o playbook salvo no tenant tem `identity.businessName` e `identity.offer` preenchidos (os demais campos podem usar o fallback do resolver). Sem isso, o envio automático é bloqueado.

O playbook é a fonte de contexto da **identidade, oferta e roteiro**. A primeira mensagem do cold prospect continua research-first (`anchor.opening`/`anchor.permission` do playbook, via `buildProspectorOpening`); a oferta/nextStep aparecem na qualificação e no próximo passo, não como pitch na abertura.

O `outreachPlan` da inteligência continua existindo para a análise, mas para cold prospect com playbook configurado a mensagem de primeiro contato usa a abertura do playbook. Sem playbook, a mensagem atual (genérica) pode ser exibida como sugestão com aviso, mas não pode ser enviada automaticamente.

### 6.4 Bloqueios

`cold-prospect-readiness.ts` devolve, para o negócio ativo:

```ts
type Readiness = {
  qualification: {
    ready: boolean;
    status: string;
    blockers: string[]; // segmento_nao_identificado, evidencias_insuficientes, score_abaixo_do_threshold, sem_contato_utilizavel
    evidenceCount: number;
    requiredEvidence: number;
    propensityScore: number;
    threshold: number;
  };
  playbookConfigured: boolean;
  blockersAutomatic: string[]; // blockers + playbook_nao_configurado + agente_desativado + canal_nao_conectado + fora_da_janela + limite
  channels: {
    whatsapp: { allowed: boolean; connected: boolean; automaticAvailable: boolean };
    phone: { available: boolean; manual: true };
    email: { available: boolean; allowed: boolean; supported: false };
    instagram: { available: boolean; allowed: boolean; supported: false };
  };
};
```

- `blockersAutomatic` bloqueia apenas o envio pelo agente.
- `phone`/WhatsApp manual ficam disponíveis se houver telefone e o usuário tiver escrita; a UI mostra warnings e exige `acknowledgeWarnings` quando `blockersAutomatic` não está vazio.
- A avaliação de qualidade deve ser extraída do job e usada por job, leitura e guarda de envio, para não existir divergência entre “a tela diz pronto” e “o envio diz bloqueado”.

### 6.5 Dono e tarefas

- Na importação manual: definir `leads.assignedTo` e `deals.assignedTo` para o usuário autenticado quando ele for elegível; se não for, usar `pickNextVendedor(tenantId, ...)`; se nada resolver, manter “sem responsável” explícito.
- Tarefas automáticas usam `lead.assignedTo ?? deal.assignedTo`. O recálculo preenche `lead.assignedTo` somente se estiver vazio e houver dono no negócio, registrando a mudança.
- Marcas idempotentes em `activities`:
  - `origem = "cold_prospect"` e `origemTemplateKey`:
    - `cold_prospect_qualification` — “Completar qualificação do prospect”;
    - `cold_prospect_next_action` — “Preparar primeiro contato”;
    - `cold_prospect_first_contact_whatsapp` — envio manual via `wa.me`;
    - `cold_prospect_first_contact_phone` — ligação;
    - `cold_prospect_followup` — follow-up manual/assistido.
- Sincronização:
  - não pronto: garante **uma** atividade de qualificação com dono e prazo de 24h;
  - pronto: conclui a qualificação pendente e garante **uma** atividade de próximo passo (se ainda não houver contato registrado), com dono e prazo de 2h;
  - contato já registrado (atividade de contato concluída): não recria qualificação/próximo passo; a UI passa a mostrar o contato e o follow-up.
  - não usar “existe qualquer atividade pendente” como bloqueio para criar a tarefa do fluxo; usar apenas as marcas acima.
- O job de enriquecimento e o recálculo manual chamam a mesma sincronização. O recálculo manual **não** dispara envio automático; ele atualiza o gate, as tarefas e o próximo passo.

### 6.6 Primeiro contato

- Preparar não envia automaticamente no modo assistido; o clique em “Aprovar e executar” é a aprovação explícita.
- WhatsApp com agente: cria/reaproveita a `agent_task` do SDR com a mensagem do playbook, aprova e executa somente após a ação do usuário. Revalidar gate/canal na aprovação e execução.
- WhatsApp manual: cria uma atividade pendente marcada, devolve a URL `wa.me` com a mensagem codificada; o envio é feito pelo aparelho do usuário. A UI não afirma que foi enviado até o usuário registrar.
- Telefone: cria atividade pendente `ligacao` com o roteiro; a UI mostra número/`tel:` quando suportado.
- Resultado: conclui a atividade de contato, grava resposta estruturada em `activities.formularioRespostas`/`resultadoExecucao`, atualiza `novo_decisor`/`novo_proximo_passo` via o mesmo mecanismo auditado das respostas de etapa, define `lead.proximaAcao`, cria follow-up (data informada ou +48h) e/ou agenda o próximo passo. Não move a etapa automaticamente.
- Se o usuário não responder/não atender, o follow-up fica pendente no responsável; se houver interesse, o próximo passo é uma reunião/contato na data informada. O SDR/48h existente continua valendo para o caminho de WhatsApp automático.

### 6.7 Sugestão de playbook (P1)

Para qualquer lead cold prospect com playbook ausente, a UI oferece “Gerar sugestão de abordagem”:

- campos determinísticos: `identity.businessName` (perfil/tenant), `identity.sector` (setor efetivo);
- `identity.offer` e `nextStep.offer` sugeridos a partir do template de proposta ativo compatível com o setor (matching por tokens normalizados; ex.: “Parceria com agências de viagem”);
- persona, âncora, diagnóstico e objeções sugeridos via gateway de IA já existente, com schema JSON do `ProspectorPlaybook`, usando perfil da empresa, setor, oferta e template; sem inventar fatos fora das fontes;
- o resultado é exibido para revisão, nunca salvo automaticamente. Ao salvar, grava `parametros.prospectorPlaybook` em `tenant_agent_configs` (agentKey `prospector`) e marca o diagnóstico como configurado. O playbook padrão research-first é o fallback para campos não preenchidos.

## 7. API

Todos os endpoints seguem o isolamento por tenant e as guardas de acesso existentes de lead.

### `GET /api/leads/:id/next-step?dealId=...`

Leitura. Retorna `applicable=false` para leads não-cold ou sem configuração de prospecção ativa. Para cold prospect, retorna:

```ts
{
  applicable: true;
  leadId; dealId; stage; ownerId;
  segment: { value; source };
  playbook: { configured; source; offer; nextStepOffer };
  qualification: { ready; status; blockers; evidenceCount; requiredEvidence; propensityScore; threshold };
  channels: { whatsapp; phone; email; instagram };
  contact: { recorded; pendingActivityId?; lastActivityId?; lastChannel?; lastAt? };
  next: {
    title; reason;
    action: "research" | "configure_playbook" | "prepare_whatsapp_agent" | "open_whatsapp_manual" | "create_phone_task" | "advance" | "none";
    primaryLabel; secondaryLabel?;
    blockers: string[];
  };
  suggestedMessage?: string;
  playbookSuggestion?: Partial<ProspectorPlaybook>; // campos sugeridos; nunca é salvo automaticamente
}
```

Regra de recomendação:

1. `qualification.ready === false` → ação primária `research` (Pesquisar agora); envio automático desabilitado; telefonar/WhatsApp manual disponível como secundário com aviso.
2. pronto, mas `playbook.configured === false` → `configure_playbook`; envio automático desabilitado; manual disponível com aviso.
3. pronto + playbook + WhatsApp conectado + permitido → `prepare_whatsapp_agent` (abre o diálogo de primeiro contato/aprovação); manual como secundário.
4. pronto + playbook + sem WhatsApp conectado → `open_whatsapp_manual` (se houver telefone) e `create_phone_task` como secundário.
5. contato já registrado → `advance`/próximo passo; não volta a oferecer primeiro contato.

`blockers` deve explicar em linguagem de produto (ex.: “Faltam evidências públicas: 1 de 2”, “Setor não identificado”, “Playbook do Prospector não configurado”, “WhatsApp não conectado”). A UI não deve exibir códigos técnicos crus.

### `POST /api/leads/:id/qualification/recalculate`

Body `{ dealId? }`. Recalcula a partir dos dados atuais do lead (não faz nova busca web), atualiza o dossiê, score/blockers, tarefas e `lead.proximaAcao`. Idempotente. Não dispara envio automático. Resposta com o mesmo formato de read `qualification` + `next` + `taskId`/`activityId` quando houver sincronização.

A pesquisa web continua sendo o `POST /api/leads/:id/enrich` existente; o frontend aplica os campos vazios pelo diálogo existente e só depois chama o recálculo. O recálculo também pode ser chamado após salvar o playbook.

### `POST /api/leads/:id/first-contact`

Body:

```ts
{
  dealId?: string;
  channel: "whatsapp" | "phone";
  mode?: "agent" | "manual"; // whatsapp padrão: agent se conectado; manual por escolha explícita
  message?: string;
  acknowledgeWarnings?: boolean;
}
```

- `whatsapp` + `agent`: revalida gate/playbook/canal/janela/limites; cria `agent_task` do SDR com a mensagem (override do playbook permitido); retorna `taskId`, `status`. O frontend só deve chamar após o clique de aprovação.
- `whatsapp` + `manual`: exige `acknowledgeWarnings` se houver bloqueio; cria/reaproveita atividade marcada e retorna `activityId` + `waUrl`.
- `phone`: exige `acknowledgeWarnings` se houver bloqueio; cria/reaproveita atividade `ligacao` com roteiro; retorna `activityId`.
- Erros de negócio claros: `COLD_PROSPECT_NOT_READY`, `PROSPECT_PLAYBOOK_NOT_CONFIGURED`, `WHATSAPP_NOT_CONNECTED`, `OUTSIDE_CONTACT_WINDOW`, `CONTACT_LIMIT_REACHED`, `PHONE_MISSING`.

### `POST /api/leads/:id/first-contact/result`

Body com `activityId`, `dealId?`, `outcome` (`connected`, `no_answer`, `interested`, `not_interested`, `other`), `decisionMakerReached`, `summary`, `nextStep`, `nextAt?`, `scheduleFollowUp?`. Conclui a atividade, atualiza as respostas da etapa Novo, `proximaAcao` e cria a próxima atividade/follow-up. Não move a etapa. Idempotente por `activityId`; se a atividade já tiver sido concluída, retorna 409 com o estado atual.

### `POST /api/leads/:id/prospecting-playbook-suggestion` (P1)

Gera a sugestão de playbook com o gateway de IA existente, combinando os campos determinísticos de identidade/oferta com os campos de roteiro (persona, âncora, diagnóstico, próximo passo). Não grava. O save continua pelo `PATCH /api/agent-configs/prospector` existente, com o `parametros.prospectorPlaybook` revisado; não criar um segundo formulário de gravação. A resposta traz o playbook parcial e a origem de cada bloco (perfil, template, IA) para a UI exibir.

### Guardas em rotas existentes

- `POST /sdr-templates/send-approach` e `POST /api/tenants/:tenantId/agent-tasks/:id/approve|execute`: para cold prospect, revalidar `blockersAutomatic`; devolver 409 com o código/mensagem em vez de criar/enviar. Não alterar o comportamento de leads inbound/outros agentes.
- `routes/prospector.ts`: aceitar `segmento`/`localidade` no body de importação, gravar no lead, chamar o job com o contexto e não depender da chamada de tags; reutilizar a atribuição do fluxo de fila.
- `jobs/leadEnrichment.ts`: usar o segmento efetivo, o playbook resolvido, o gate e a sincronização de tarefas; o playbook ausente deve aparecer no dossiê e no `next-step`, não ser mascarado por `geral`.
- `analyze-intelligence.ts`: incluir o playbook resolvido no contexto da análise (P1) e não usar texto genérico como CTA principal da ficha.

## 8. UI

### Onde aparece

- `LeadWorkspace.tsx` (resumo “Inteligência do Cliente”) → título/motivo do próximo passo vindo do `useLeadNextStep`; “Ver análise” mantém a análise de IA.
- `LeadServiceJourney.tsx` (“Próxima melhor ação”) → mesmo título/motivo; sem botão de execução duplicado.
- `LeadDetail.tsx` (bloco detalhado “Próxima melhor ação”) → `ColdProspectNextStepCard` com bloqueios, CTA e mensagem. Para leads não-cold, o bloco atual permanece.
- `LeadWorkspace.tsx`/`LeadDetail.tsx` compartilham o hook/cache; o `dealId` ativo é sempre passado.

### Estados

- **Pesquisa pendente:** lista de bloqueios, CTA **Pesquisar agora** (abre o diálogo de edição existente com a busca já disparada), secundário **Abrir no meu WhatsApp**/**Criar tarefa de ligação** com aviso e confirmação.
- **Playbook pendente:** “O agente Prospector ainda não tem abordagem configurada”, CTA **Gerar sugestão de abordagem** (P1) e **Configurar manualmente**; sem “Aprovar e executar”.
- **Pronto/WhatsApp conectado:** mensagem do playbook em textarea editável, botão **Aprovar e executar** (agent task) e **Abrir no meu WhatsApp** como manual. O botão só aparece se o backend confirmar canal/playbook/gate.
- **Pronto/sem WhatsApp:** mensagem editável e botões **Abrir no meu WhatsApp** (gera `wa.me` com texto) e **Criar tarefa de ligação**; texto explícito “WhatsApp automático não conectado”.
- **Contato pendente:** card mostra a atividade, canal, prazo; **Registrar resultado** abre o diálogo de desfecho.
- **Contato registrado:** marca data/resultado, mostra follow-up/próximo passo e mantém **Avançar atendimento**.

### Mensagem e segurança

- A mensagem do primeiro contato é o roteiro research-first do playbook (ou a sugestão marcada como genérica quando não há playbook). A UI deixa editar; o texto editado é o que vai na `agent_task`/`wa.me`.
- O botão não deve prometer envio por e-mail/Instagram (fora do lote).
- Nenhum texto de sucesso será mostrado sem confirmação de status real; `erro` do agent task aparece como falha com a mensagem do backend.
- “Pesquisar agora” não sobrescreve campo preenchido; mantém o contrato de preencher apenas vazios. O usuário revisa e salva no diálogo existente; o diálogo recebe uma prop/callback de pós-save para a ficha chamar o recálculo, sem alterar o contrato de gravação do cadastro.
- Após salvar a pesquisa, a ficha chama o recálculo e atualiza o painel; se o gate continuar bloqueado, os blockers permanecem visíveis.

### Sugestão de playbook

Diálogo com os campos propostos (identidade, oferta, persona, âncora, diagnóstico, próximo passo). O botão “Salvar sugestão” só grava após revisão; fonte/IA e campos determinísticos são identificados. Quando salvo, a ficha oferece “Atualizar análise”/recálculo e o `next-step` passa a mostrar playbook configurado. O formulário completo do agente Prospector continua sendo a fonte de edição avançada.

## 9. Segurança, idempotência e auditoria

- Todas as leituras/escritas validadas por tenant e pela guarda de acesso do lead (`lib/lead-access.ts`); escrita exige `resolveLeadWriteAccess`.
- O endpoint de próximo passo não expõe tokens, prompts, chaves ou dados de outro tenant.
- Deduplicação por marcas de atividade e por `agent_task` SDR existente; não criar duas tarefas/links para o mesmo passo.
- `acknowledgeWarnings` e o motivo do contato manual ficam registrados (atividade/resultado). O usuário que disparou a ação fica rastreável no histórico.
- Gate/playbook/canal revalidados no backend no preparo e na aprovação/execução, não apenas na tela.
- Logs de bloqueio e erro de envio; nenhum envio é marcado como concluído sem resposta real do provedor.
- Não há alteração de dados do tenant sem ação do usuário, exceto a normalização de segmento/dono na importação e a sincronização de tarefas do próprio fluxo.

## 10. Testes

### Backend

- `services/prospecting-context.test.ts`: precedência do setor; playbook configurado vs ausente; `configured` só com identidade/oferta; configuração runtime; sugestão determinística (template compatível).
- `services/cold-prospect-readiness.test.ts`: bloqueios de qualidade, `playbook_nao_configurado`, canal, janela; diferença entre bloqueio automático e disponibilidade manual.
- `services/cold-prospect-tasks.test.ts`: tarefa de qualificação com dono; transição para pronto conclui qualificação e cria próximo passo; contato registrado não recria; idempotência.
- `routes/prospector.import.test.ts` (ou teste de contrato): importação manual grava segmento/metadata/dono no insert; não depende de tags; job recebe contexto.
- `routes/cold_prospect.routes.test.ts`: next-step states; recalculate idempotente; first-contact agent bloqueado sem gate/playbook/canal; manual com acknowledge; result atualiza respostas/próxima ação/follow-up; 409 em duplicidade.
- `services/sdr-first-approach-gate.test.ts`: cold prospect não pronto/bloqueado não cria task; ao passar, task pendente/aprovação; não regride inbound.
- Ajustar testes existentes que mockam `leadEnrichment`/`agent_tasks`/`sdrService` se os novos helpers mudarem imports.
- Gates do repositório: `tsc` launch-ci, `node build.mjs`, testes direcionados.

### Frontend

- `components/lead/ColdProspectNextStepCard.test.tsx`: estados research/playbook/ready-connected/ready-manual/contact-recorded; botões corretos; nenhum “Aprovar e executar” quando bloqueado.
- `components/lead/ColdProspectPlaybookDialog.test.tsx`: sugestão, revisão, salvar.
- `components/lead/ColdProspectFirstContactDialog.test.tsx`: edição da mensagem; `wa.me` codificado; aviso/acknowledge; canal ligação.
- `components/lead/ColdProspectContactResultDialog.test.tsx`: campos, envio, erro do backend, sucesso.
- `useLeadNextStep` (ou teste de integração) compartilhando cache entre resumo/detalhe; fallback para comportamento atual em lead não-cold.
- Reaproveitar `lib/crm/lead-enrichment.test.ts`; adicionar teste do callback de recálculo após salvar no diálogo existente.
- Gates: `vite build`, `audit:bundle`, testes direcionados.

### Manual / homologação (tenant Aj Termas)

1. Abrir o lead Esitur e o negócio ativo; confirmar setor “agências de viagens”, bloqueios corretos, playbook ausente e ausência de “Aprovar e executar” automático.
2. “Pesquisar agora” → buscar dados no diálogo existente → salvar campos vazios → recálculo; conferir fontes/evidências e blockers atualizados.
3. Gerar/salvar sugestão de playbook; conferir mensagem research-first e a oferta de parceria no roteiro.
4. Sem WhatsApp conectado: “Abrir no meu WhatsApp” deve abrir `wa.me` com a mensagem; “Criar tarefa de ligação” deve criar atividade. Registrar resultado e conferir perguntas do Novo, próxima ação e follow-up.
5. Com WhatsApp conectado em homologação: “Aprovar e executar” cria e executa a `agent_task`; falha real aparece como erro, não como sucesso.
6. Lead não-cold: nenhum CTA/estado novo deve aparecer; comportamento atual preservado.
7. Não fazer migration/backfill; validar o lead piloto pela ação assistida.

## 11. Rollout, observabilidade e rollback

1. P0 em PR próprio, validado em sandbox e Contabo, deployado; verificar lead piloto e não regressão de leads não-cold.
2. P1 em PR próprio, dependente de P0; deploy e homologação do fluxo manual/agente.
3. Após publicar: conferir `last-frontend-status`/`last-status`, healthcheck `/api/auth/healthz`, bundle do frontend e o `GET /next-step` do lead piloto.
4. O lead piloto será corrigido por “Pesquisar agora”/“Recalcular” com o playbook configurado; não haverá backfill em massa.
5. **Rollback:** frontend pelo release anterior e backend pela imagem anterior (`vendorai-api:main-<sha anterior>`); sem migration a reverter. As marcas de atividades novas são aditivas e inócuas sem o código novo.

## 12. Fases de implementação

### P0 — coerência e segurança do próximo passo

- Resolver de contexto/playbook/canal.
- Importação manual com setor/contexto/dono; job usando o mesmo resolver.
- Readiness + sincronização de tarefas com dono.
- `GET /next-step`; bloqueio de envio automático sem gate/playbook/canal; mensagem do primeiro contato usando playbook.
- UI: card de próximo passo com bloqueios, sem “Aprovar e executar” indevido; comportamento atual fora de cold prospect.
- Testes e gates; PR/deploy.

### P1 — pesquisa, sugestão e primeiro contato assistido

- “Pesquisar agora” reutilizando o diálogo existente; recálculo da qualificação; bloqueios atualizados.
- Sugestão de playbook (determinística + IA com revisão) e save em `tenant_agent_configs`.
- `POST /first-contact` (agente/manual) e `POST /first-contact/result`; `wa.me`/ligação; registro de resultado e follow-up.
- Atualização das respostas da etapa Novo via mecanismo auditado; follow-up e Central de Trabalho.
- UI/dialogs, teste de integração, gates; PR/deploy.

## 13. Arquivos provavelmente alterados

Backend:

- `artifacts/api-server/src/routes/prospector.ts`
- `artifacts/api-server/src/routes/cold_prospect.ts` (novo)
- `artifacts/api-server/src/routes/agent_tasks.ts`
- `artifacts/api-server/src/jobs/leadEnrichment.ts`
- `artifacts/api-server/src/jobs/prospectorQueue.ts` (reaproveitar extração de metadata/atribuição)
- `artifacts/api-server/src/services/sdrService.ts`
- `artifacts/api-server/src/services/omnichannel.ts` (helper de canal)
- `artifacts/api-server/src/lib/prospector-consultive.ts`
- `artifacts/api-server/src/lib/analyze-intelligence.ts` (P1, contexto do playbook)
- novos serviços em `artifacts/api-server/src/services/` (seção 5)
- testes direcionados.

Frontend:

- `artifacts/frontend/src/pages/LeadWorkspace.tsx`
- `artifacts/frontend/src/pages/LeadDetail.tsx`
- `artifacts/frontend/src/pages/LeadServiceJourney.tsx`
- `artifacts/frontend/src/components/lead/ColdProspectNextStepCard.tsx`
- `artifacts/frontend/src/components/lead/ColdProspectPlaybookDialog.tsx`
- `artifacts/frontend/src/components/lead/ColdProspectFirstContactDialog.tsx`
- `artifacts/frontend/src/components/lead/ColdProspectContactResultDialog.tsx`
- `artifacts/frontend/src/hooks/useLeadNextStep.ts`
- testes direcionados.

## 14. Critério de aceite

- Nenhum card de lead cold prospect mostra “Aprovar e executar” quando gate, playbook ou canal não permitem.
- Lead com `prospector_config.setor` definido mas `mercadoSegmento` vazio é classificado corretamente sem depender de tags posteriores.
- Toda tarefa de qualificação/próximo passo gerada pelo fluxo tem responsável (ou a ausência é explícita e visível).
- “Pesquisar agora” atualiza evidências com revisão, recalcula e mantém o usuário informado dos bloqueios restantes.
- Sem WhatsApp conectado, o responsável consegue preparar o contato manual (`wa.me`/ligação), registrar o resultado e ter um follow-up na Central de Trabalho.
- Com WhatsApp conectado e permissão, o envio pelo agente só ocorre após ação explícita; falha real aparece como erro.
- Leads não-cold e o fluxo `prospects` permanecem sem mudança de comportamento.
