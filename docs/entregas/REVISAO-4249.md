# REVISAO-4249 · Revisão de compras v1
27/12/2026 · Codex · fix/ab-revisao-datas-20261227 · PR #4249

Objetivo e entrega. Permitir escolher um período direto na revisão e abrir o dia do calendário. Filtrar dias desmarcados antes de calcular ou imprimir e ignorar respostas anteriores. No planejamento mensal permanece a ação validada que transporta as exclusões. Sem mudanças de API, banco ou promoção.

Commits e arquivos em artifacts/frontend/src/pages/hotelaria/ab/
- 61376973802c7eeb2ef712a4acfb644e123abe28 datas-revisao.ts
- 9449fadc42b73f939fe77b534acff99eb4adf180 datas-revisao.test.ts
- 7f54e0a5f64b5588f30840d34e838b971066e247 RevisaoSelecao.tsx
- 94839afee6dbff6996a6f1b0ba58dfeb6f03c598 Calendario.tsx
- ed1dc3f1c5e92910bad500574c366d61bdfa7619 PlanejamentoMensal.tsx
- b36c3c33b20aa38818f4256c99b824a04f830d7e Dockerfile.revisao (raiz)

Evidência local. Transformação Babel TSX e execução Node com assert em adaptador local. PASS 5 (dia único, normalização, virada do ano, limites de 31 dias, seleção descontínua). PASS 2 simulações de componente com hooks e API simulados (entrada vazia para 21/12 e cálculo 21 + 23 sem 22). Não equivale a Vitest ou navegador.

Bloqueio. Registro Contabo do commit b36c3c33 retornou Not a valid object name. Operador Contabo deve sincronizar a referência da PR no clone isolado e validar Dockerfile.revisao, tipos, Vitest, build, bundle e teste móvel autenticado. Aprovação, homologação, merge e deploy pendentes. Risco de seleção diferente ao trocar período, mitigado por aviso e novo cálculo. Revalidar exclusões do mês, impressão e serviços parciais sem enviar cotações. Rollback por reversão da PR, sem migração.
