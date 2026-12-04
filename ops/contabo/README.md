# ops/contabo — scripts operacionais da VPS (espelho)

**Fonte da verdade:** `/opt/vendorai/*.sh` na Contabo (`root@31.220.96.205`).
Este diretório é um **espelho versionado** para rastreabilidade (antes os scripts existiam só no servidor). Se editar no servidor, atualize o espelho no mesmo lote — e vice-versa.

| Arquivo | Onde roda | Para que serve |
| --- | --- | --- |
| `deploy-backend.sh` | cron `*/2 * * * *` | Detecta commit novo na `main`, builda `docker.io/vendorai-api:main-<sha>` (gate tsc + esbuild), sobe **homologação (:5000) → healthcheck → produção (:5001) → healthcheck**, com rollback automático. Mantém as 3 imagens `main-*` mais recentes. |
| `deploy-frontend-auto.sh` | cron `*/3 * * * *` | Detecta commit novo, usa o **mesmo** `deploy.lock`, chama `deploy-frontend.sh`, atualiza `deploy-state/last-frontend-status`. |
| `deploy-frontend.sh` | chamado pelo auto | `pnpm install` + `vite build`, publica em `/var/www/vendorai-app/releases/<sha>` e troca o symlink `current` **só se o build passar** (valida `index.html`). Chama `prune-releases.sh` no fim. |
| `prune-releases.sh` | chamado pelo deploy e pelo `disk-guard` | Retenção: mantém os **10** releases mais recentes + o release apontado por `current`. Suporta `DRY_RUN=1` e `KEEP_RELEASES=N`. |
| `disk-guard.sh` | cron `0 */2 * * *` | Se o disco passar de **85%**: `docker image prune`, `docker builder prune`, `prune-releases`, `apt-get clean`, vacuum de journal e caches. **Espera até 15 min** pelo `deploy.lock` (`flock -w`) em vez de apenas pular a limpeza. |

## Histórico relevante

- **2026-12-04 — disco a 97% (7 GB livres).** Causa: `/var/www/vendorai-app/releases` com **270 releases × ~48 MB = 13 GB** (sem retenção) e 22,9 GB de build cache. O `disk-guard` pulava a limpeza sempre que via o `deploy.lock` ocupado (deploy a cada 2-3 min, build de ~5 min) — na prática nunca limpava.
  - Limpeza segura aplicada: build cache + imagens dangling (31 GB) e retenção de releases (261 removidos, 12 GB). Resultado: **97% → 74%** (51 GB livres).
  - Correções: retenção automática no `deploy-frontend.sh` + `disk-guard` com `flock -w 900` e chamada ao `prune-releases.sh`.
  - Rollback de frontend continua possível: os 10 releases anteriores ficam no disco (`ln -sfn /var/www/vendorai-app/releases/<sha> /var/www/vendorai-app/current`).
- **Incidente ALINHA-01 (2026-11-26):** limpar camadas enquanto um `docker build` roda corrompeu a exportação da imagem. Por isso a limpeza é sempre serializada pelo `deploy.lock`.

## Comandos úteis

```bash
cat /opt/vendorai/deploy-state/last-status            # backend
cat /opt/vendorai/deploy-state/last-frontend-status   # frontend
tail -3 /opt/vendorai/logs/prune-releases.log
DRY_RUN=1 bash /opt/vendorai/prune-releases.sh        # simula a retenção
sudo flock -w 300 /opt/vendorai/deploy.lock bash /opt/vendorai/prune-releases.sh
df -h / ; docker system df
```
