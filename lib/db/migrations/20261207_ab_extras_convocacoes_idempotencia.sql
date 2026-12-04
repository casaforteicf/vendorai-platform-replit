-- H08 (auditoria da Hotelaria, 03/12/2026): idempotência da convocação de extra.
--
-- Uma convocação "prevista" por (tenant, extra, data, serviço). Repetir o
-- clique, reenviar a requisição ou duas abas concorrentes devolvem/atualizam a
-- mesma linha em vez de duplicar a convocação.
--
-- Não aplicada automaticamente: executar no ambiente de homologação e depois
-- em produção conforme o processo de release (a API também devolve a linha
-- existente quando a chave ainda não está indexada).

CREATE UNIQUE INDEX IF NOT EXISTS ab_extras_convocacoes_prevista_uidx
  ON ab_extras_convocacoes (tenant_id, extra_id, data, coalesce(servico, ''))
  WHERE status = 'prevista';
