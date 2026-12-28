# ABTEST-4250 · Recuperação de leituras A&B v1
27/12/2026 · Codex · fix/ab-regressoes-leitura-20261227 · PR #4250 sobre #4249

Objetivo. Evitar recorrência das falhas em serviços e revisão de compras. Nova tentativa de leitura sem repetir operações de escrita. Separação do erro de fornecedores, validação do calendário, estado sem resultado, isolamento de estado ao trocar de hotel. Testes atualizados para cotação em vez da ação antiga de gerar ordem. Sem alteração de banco ou API.

Arquivos em artifacts/frontend/src/pages/hotelaria/ab e Dockerfile na raiz
- 56e745ea3d98f639dded2805497847e8284df5f9 RevisaoSelecao.tsx
- 7eaa4487c3e3da370bcaa674d73ac3b89192362a RevisaoSelecao.test.tsx
- 01e87500c98b10bf3177a82998f84e6f9009360a ServicoDialog.tsx
- e5014901025d1bdc0f24af845549a184b788e364 ServicoLeitura.test.tsx
- 435130ee25b414a51fb46dc6249937e95e57c13c Dockerfile.revisao

Evidências. Vitest 3.2.4 local, jsdom 26, React 19.1.1, dependências instaladas em recorte isolado com mocks de rede, login e subeditores. Antes, sete falhas na suíte obsoleta. Com as expectativas atualizadas, reproduzidos dois problemas de recuperação. Depois, 26 testes passaram em UTC e America/Sao_Paulo. Cinco testes de datas, seis de agenda, dois do editor, doze de compras e um de recuperação de café após falha simulada. Cobertura de resposta tardia, dias ausentes, fornecedor indisponível, cotação recusada e ausência de gravação automática.

Bloqueio. O operador da Contabo não encontrou o objeto 435130ee no registro do lote. Responsável de infraestrutura deve sincronizar a referência da PR no clone isolado. Pendentes build, tipos, bundle, teste autenticado de 21/12, homologação e aprovação. Não integrado nem promovido nesta entrega. Risco residual de falha persistente da API ou ausência da coluna da agenda. A nova tentativa não corrige esquema. Reverter a PR para rollback.
