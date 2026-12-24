# ABINTEGRADO-4239 • A&B • v2 • 23/12/2026

A mesma PR #4239 amplia a v1 abaixo. Inclui PDV, caixa, preços de venda, perfis, estoque por local, emissão de comandas pelo navegador e lançamento em conta aberta do quarto. O painel e o financeiro usam corte de São Paulo e distinguem posição global de local. Corrigido registro repetido de rotas de refeições.

## Limites
Um caixa ativo por hotel. Cada pedido é enviado de uma vez. O navegador não comprova entrega física de impressão. PIX e cartão registram confirmação externa manual. Referência fiscal não emite nota. Não há captura TEF, integração fiscal nem conciliação automática de vendas com DRE nesta etapa. As atribuições de perfis são administrativas no banco.

## Evidência e liberação
Simulação local em SQLite com SQL adaptado e dados sintéticos, sem garantias de concorrência PostgreSQL. Venda de R$ 104 em quarto, repetição, reversão a zero, baixa e retorno de insumos, cancelamento sem retorno, bloqueio por saldo, preço alterado, mesa ocupada, conta ou turno fechado e reimpressão controlada. Testes de cálculo e papéis no Dockerfile de verificação.
Antes de publicar, validar build e testes na Contabo. Revisar lib/db/migrations/20261223_ab_pdv.sql e obter autorização expressa de Marcos para aplicar as cinco tabelas no Supabase. Validar em banco isolado RLS, estornos, concorrência, saldos e fluxo real de tela. Para habilitar, definir AB_PDV_TENANTS com os IDs aprovados separados por vírgula na API e VITE_AB_PDV=1 no build da interface. O Dockerfile de validação ativa apenas a interface. Para reverter, fechar e conciliar comandas, desabilitar flags e restaurar a versão anterior preservando histórico. Sem aplicação de migração ou publicação neste registro.

## Histórico da primeira revisão

# ABINTEGRADO-4239 • A&B • v1
23/12/2026 • Codex • feat/ab-precos-preparo-20261223 • PR #4239 • base 2d733b476, incorpora 6f32e03ce8. SHA e arquivos no histórico da PR.

## Entrega
B01 alinha previsões existentes ao dia do AJ em calendário, painel e total de atendimentos, sem regravar históricos. B02 conversão nas estimativas de produção, escala, recebimentos e painel, editor com confirmação do preço compartilhado. B03 CMV de estoque deduzido uma vez. B04 bloqueio de avanço e recebimento de ordem incompleta, proteção por insumo em datas coincidentes na geração e adjudicação. Sobreposição exige revisão, sem fracionamento automático. B05 validação de temperatura por insumo, travas de ordem e conferência de unidade. B06 sinalização de posição defasada. B07 revisão das pendências técnicas. B08 bloqueio de impressão vazia. Importação e originais acessíveis em Receitas, revisão pela seleção. Rotas mantidas.

## Evidência e pendências
Sintaxe Babel e cenários locais Node com dependências simuladas. Calendário 145 + 72, 217 em cinco serviços, 181 equivalentes, refeitório e evento independentes. Custos 150 g a 39,90/kg × 151,2 = R$ 904,93. Receita 200 e CMV 70 geram resultado 130. Testados intervalos sobrepostos, cancelamento, outro hotel, validação sem produto, CSV, quatro pesagens, repetição de fechamento e escopo de escrita. Verificação local não comprova banco concorrente, navegador integrado ou produção.

Não altera cadastros, preços, ordens antigas, permissões ou dados do AJ. Hotel deve fornecer preços, rendimentos e contagens reais. Aguardar build e testes integrados da Contabo com backend/Dockerfile.abintegrado. Conferir corte de estoque, autorização, estorno, envio e recebimento em ambiente isolado. Sem implementação nova de PDV, fiscal, pagamento, débito em quarto ou restauração. Sem homologação, merge ou publicação neste registro. Reversão por revert da PR e versão anterior, sem desfazer lançamentos.
