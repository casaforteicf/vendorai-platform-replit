# ESCALAS-JORNADA-LIMITE-SETOR-20261217 • v1 • 17/12/2026

Branch: `fix/escalas-jornada-abertura-setor-20261217`  
Base: `origin/main` @ `1d7c87061`  
Status: implementado e validado tecnicamente (build + testes); PR e publicação pendentes no momento do commit.

## Corrigido

O motor **Pensar escala** podia deslocar uma pessoa para começar antes da abertura do setor. Na prática, um garçom do **Salão M** com horário-base 06:00–15:24 chegou a receber ajustes como 03:00–12:24.

Causa: a busca limitava apenas o deslocamento de 3 horas e avaliava cobertura dentro das faixas de demanda. Presença antes da abertura não era penalizada, então o motor usava esse tempo como “livre” para reduzir excesso em outro horário.

Correção:

- o motor calcula a janela de funcionamento de cada setor a partir da união dos turnos em `JANELAS`;
- a nova entrada não pode ser anterior à abertura do setor, salvo se o horário-base já estiver antes (nesse caso ele é preservado como limite);
- a nova saída não pode ser posterior ao fechamento, salvo se o horário-base já estiver depois;
- a tela **Pensar escala** passa a informar que o turno não começa antes da abertura nem termina depois do fechamento;
- o cargo do colaborador não é alterado. O motor continua usando setor, turno, jornada e demanda, não o texto do cargo.

Exemplo validado: Salão M, abertura 06:00. Um colaborador com base 06:00–15:24 não pode mais ser movido para 03:00.

## Observação operacional

Ajustes antigos já aplicados no rascunho local continuam locais até serem descartados. Como a versão salva não contém essas exceções, restaurar a versão salva no Histórico remove os horários antigos; outras edições locais não salvas também seriam descartadas. Depois da atualização, gerar o Pensar escala novamente.

## Arquivos alterados

- `artifacts/frontend/src/lib/escala-jornada.ts`
- `artifacts/frontend/src/lib/escala-jornada.test.ts`
- `artifacts/frontend/src/pages/hotelaria/escala-jornada/PlanejarJornada.tsx`

Backend: não alterado.

## Validação executada

| Comando | Resultado |
| --- | --- |
| `pnpm --dir artifacts/frontend exec vitest run src/lib/escala-ab.test.ts src/lib/escala-ab-cenarios.test.ts src/lib/escala-jornada.test.ts src/lib/escala-print.test.ts src/lib/escala-xlsx.test.ts src/pages/hotelaria/HotelEscalas.cobertura.test.tsx src/pages/hotelaria/escala-jornada/PlanejarJornada.test.tsx` | **7 arquivos, 46 testes aprovados** |
| `pnpm --dir artifacts/frontend run build` | **EXIT 0**, bundle budget aprovado |
| `pnpm --dir artifacts/frontend run typecheck` | vermelho por erros pré-existentes fora deste lote; sem ocorrências nos arquivos alterados |
| Simulação com o turno Salão M 06:00–15:24 e demanda | nenhum ajuste começou antes de 06:00 |

## Pendências

- PR, homologação e publicação.
- O ajuste não transforma o colaborador em outro turno nem muda cargo, jornada, folgas, faltas, metas ou extras.
- A abertura/fechamento usados são os das janelas atuais de `JANELAS`; se esses horários mudarem, a regra acompanha a configuração.
