# SETORES-4246 — Escalas

27/12/2026 · Codex · PR #4246 · feat/escalas-setores-campos-20261227 · código e build bf7528590451997fdfef5fa9962eed6d175a5861

Setores e campos no rascunho, acesso pela cobertura, edição de setor com propagação aos turnos e à equipe, cargos, janelas, base de ocupação e modelos associados às regras existentes. Até 20 combinações incluindo as oito iniciais. Dados gravados no estado da escala, preservando índices das metas e dos extras. Novos grupos começam sem demanda. Configurar parâmetros e recalcular. Sem migração ou alteração em escalas publicadas.

Validação local por node run.cjs com adaptador Babel e assert do Node. 25 casos de escala-ab e 2 casos de cadastro passaram. Simulação adicional de cobertura, sugestões e impressão com setor novo. Conferidos os dez arquivos contra o GitHub. Pendente execução do Dockerfile.setores na Contabo, incluindo Vitest, build, auditoria e homologação. Conferir persistência após recarregar e isolamento por unidade antes de promover. Reversão pela imagem anterior, preservar cópia dos rascunhos com catálogo personalizado antes da reversão.
