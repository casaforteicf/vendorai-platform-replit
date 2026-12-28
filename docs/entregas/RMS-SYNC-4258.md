# RMS-SYNC-4258 v1 · 28/12/2026
PR #4262 · infra/rms-4258-sync · af559bdf a 04d5205a. Apoio à #4261. Diretório ops/contabo/rms-sync. Serviço, timer, lista, sincronizador, instalação e teste. Sem modificação no operador privilegiado. A versão do operador no Git não contém registerLot e não deve substituir o instalado.
 
## Instalação pelo administrador
Revisar a PR, confirmar o caminho do clone em sync.sh, a origem GitHub e acesso de leitura do usuário vendorai. Em uma cópia revisada da branch de infraestrutura, a partir da raiz, executar `sudo bash ops/contabo/rms-sync/install.sh`. Não sobrescreve arquivos divergentes. Conferir `journalctl -u vendorai-rms-sync.service -n 20`. Esperado RMS-4258 verified 7d37da385a8957fa0ae73700bc3124fb6f8d5c26 na primeira busca. Só então registrar lote e validar build. Não executa deploy.
 
## Operação
A cada 5 min consulta /etc/vendorai/rms-sync.allow, mantido por root. Uma linha por lote, branch e SHA completo separados por espaço. Somente incluir revisões aprovadas. Novo SHA exige novo lote. Lotes já verificados dispensam rede. Desativação com `sudo systemctl disable --now vendorai-rms-sync.timer`. Preserva commits e arquivos do clone.
 
## Evidências
bash -n em cada script, bash test.sh com repositórios temporários e systemd-analyze verify nas unidades passaram localmente. Validados repetição, preservação de checkout, origem incorreta, branch movida, caminho inválido e conflito de SHA. Sem execução na Contabo, homologação ou publicação. Agente remoto offline, interface atual sem instalação ou fetch. Pendente administrador da VPS.