# FOLGAS-4245 • versão 1 • 27/12/2026 • Codex
PR #4245 • fix/escala-proposta-coletiva-20261227 • em implementação, sem aprovação, merge ou publicação por este lote.

## Escopo e evidências
- be864188090d5f6b88a6ad2797298d2710e7c27c Proposta coletiva por restrições, priorizando menor disponibilidade e saldo de equipe por turno. Sem promessa de ótimo global.
- 09c38452afd55a2aed2c69895816715f51dcc00e Quatro testes adicionais de cobertura, datas, pares, 12x36, exceções e sequências.
- 2962bbaac5c8e8a87ccc5e2b6f989f0a84617139 Prévia e desfazer no rascunho. Não grava sem a ação de salvar. Não altera API ou banco.
- Escalas, janeiro/2027, versão 36. Leitura de 40 linhas, 43 déficits semanais e 1 domingo mensal. Grade anônima em simulação local com matriz padrão, sem exceções individuais, pares ou extras pré-alocados. 46 mudanças T para F zeraram bloqueios de interface e API. Com opção de evitar sete dias seguidos, 52 mudanças e zero sequências longas. Estimativa de 19 vagas de extra antes e depois. Metas e ocupação zeradas nos 31 dias impedem afirmar suficiência operacional.
- Testes locais por Babel/assert em substituição a Vitest, 41 casos, 36 meses no gerador e 24 respostas HTTP simuladas. Não houve edição da equipe no servidor.

## Próximos passos
Validar na Contabo isolada com Dockerfile.abcomprasescala. Testar a prévia, desfazer, conferir impacto em horas, cobertura por horário e períodos adjacentes antes de salvar. O cálculo por grupo não garante cobertura de funções específicas ou intervalos. Semanas parciais precisam de conferência entre meses. Não promover a imagem de teste.
