-- BRIEFING VENDI: acelera a leitura de atividades vencidas/proximas por tenant.
CREATE INDEX IF NOT EXISTS activities_tenant_status_due_idx
  ON public.activities (tenant_id, status, data_vencimento);
