# INFRA-DISCO-20261204 — Disco em 97%, retenção de releases e disk-guard

- **Lote:** INFRA-DISCO-20261204
- **Versão:** 1.0
- **Abertura/fechamento:** 2026-12-04 (GMT-3), durante a verificação do lote `MIDIAS-SESSAO-20261203`
- **Ambiente:** Contabo VPS `31.220.96.205` (produção + homologação)
- **Estado:** implementado, validado em produção e aplicado. Rollback disponível (backups `.bak-20261204-125713`).

## 1. Achado

Ao abrir acesso SSH para verificar o deploy do lote MIDIAS-SESSAO:

```
/dev/sda1  193G  186G  7.0G  97% /
```

O Postgres de produção (`vendorai-prod-db`), o Postgres de homologação e o browser de render estão no **mesmo disco**. Disco cheio = parada geral e build de deploy falhando.

Componentes:
- `docker system df`: imagens 48 GB (26,5 GB "reclaimable"), build cache **22,9 GB** (18,5 GB reclaimable), containers 313 MB, volumes 4 GB.
- `/var/www/vendorai-app/releases`: **13 GB** com **270 releases** de frontend (~48 MB cada). O `deploy-frontend.sh` publicava um release por deploy e **nunca removia os antigos**.
- `disk-guard.sh` (cron a cada 2h) *não* estava limpando: ele faz `fuser -s /opt/vendorai/deploy.lock` e, se o lock está aberto, **pula a limpeza**. Com deploy a cada 2-3 min e build de ~5 min, o lock quase sempre está ocupado. Log: `uso=95% limiar=85% / deploy em andamento; limpeza adiada` às 08:00, 10:00 e 12:00.

Durante o build do commit `fc7ff6d1a` o disco chegou a **4,3 GB livres (98%)** — a poucos GB de travar o banco.

## 2. O que foi feito

1. **Limpeza segura imediata**, serializada pelo `deploy.lock` (para não repetir o incidente ALINHA-01, 2026-11-26):
   - `docker builder prune -f` + `docker image prune -f` → **31 GB liberados** (build cache 22,9 GB → 80 MB; imagens 48 GB → 17 GB).
2. **Retenção de releases** — novo `/opt/vendorai/prune-releases.sh`:
   - mantém os **10** releases mais recentes **+** o release apontado por `current`, nunca toca em nada fora de `/var/www/vendorai-app/releases`;
   - suporta `DRY_RUN=1` e `KEEP_RELEASES=N`;
   - execução real: **261 releases removidos, 12 GB liberados** (disco 81% → 75%).
3. **Hook no deploy**: `deploy-frontend.sh` chama `prune-releases.sh` depois de validar o `index.html` e trocar o symlink — a retenção passa a valer em todo deploy (confirmado no deploy de `fc7ff6d1a` às 12:59, que já registrou `total=10`).
4. **`disk-guard.sh` corrigido**: em vez de pular quando o lock está ocupado, agora **espera até 15 min** (`flock -w 900 9`) e limpa em seguida; também chama `prune-releases.sh`. Teste controlado: guard iniciado com o lock preso por 12 s esperou **14 s** e só então limpou.
5. **Espelho versionado** dos scripts da VPS em `ops/contabo/` (antes só existiam no servidor) com README, comandos úteis e histórico.

## 3. Resultado

| | antes | depois |
| --- | --- | --- |
| Disco | 186 G usados / **7 G livres / 97%** | 143 G usados / **51 G livres / 74%** |
| Build cache | 22,9 GB | 80 MB |
| Imagens Docker | 48 GB | 17 GB |
| Releases de frontend | 270 (13 GB) | 10 (0,5 GB) |

Serviços após as mudanças: `index 200`, `/midias 200`, `/api/auth/healthz` produção **200**, `last-status` backend `OK 20261204-123801 fc7ff6d1a`, `last-frontend-status` `OK 20261204-125701 fc7ff6d1a`.

## 4. Validação

- `bash -n` nos três scripts antes e depois do upload (OK).
- `prune-releases.sh` em `DRY_RUN=1`: 270 releases, 10 mantidos, 260 listados para remoção — nenhuma remoção.
- Execução real sob `flock`: 261 removidos; `readlink -f current` íntegro; site **200**; marcadores do lote MIDIAS-SESSAO presentes no release publicado.
- `disk-guard.sh` real com disco a 75%: escreveu `deploy-state/disk-status` e saiu sem tocar no lock.
- Teste do caminho ≥ limiar: cópia com `LIMIAR=0`, lock preso por 12 s → esperou 14 s, executou a limpeza e registrou antes/depois.

## 5. Risco e rollback

- Backups no servidor: `/opt/vendorai/deploy-frontend.sh.bak-20261204-125713`, `/opt/vendorai/disk-guard.sh.bak-20261204-125713`.
- Nenhum dado, volume, container, banco ou branch foi removido. Só releases antigos de frontend (reproduzíveis por build) e cache/imagens não usadas.
- Rollback dos scripts: `cp -a /opt/vendorai/<script>.bak-20261204-125713 /opt/vendorai/<script>`.
- Rollback de frontend: `ln -sfn /var/www/vendorai-app/releases/<sha-anterior> /var/www/vendorai-app/current` (10 releases disponíveis).

## 6. Pendências / próximo passo

- Opcional: baixar o limiar para 80% ou rodar o guard a cada 1h (hoje: 85% e 2h) — com a retenção nova o uso deve estabilizar em ~75%.
- Volumes Docker com 990 MB reclaimable (não removidos de propósito).
- `ops/contabo/` é espelho: se alguém editar direto no servidor, precisa atualizar o espelho (regra registrada no README).
