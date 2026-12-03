# MIDIAS-SESSAO-20261203 — Biblioteca da Empresa sem "Missing or invalid authorization header"

- **Lote:** MIDIAS-SESSAO-20261203
- **Versão:** 1.0
- **Abertura:** 2026-12-03 15:25 (GMT-3) — relato do dono com print da tela `/midias`
- **Módulo:** Biblioteca da Empresa (`/midias`) + sessão de autenticação do frontend
- **Estado atual:** implementado e validado tecnicamente (build + testes no repositório). **Não** homologado, **não** publicado.

## 1. Sintoma relatado

Print em `2026-12-03 15:25 -03` (`app.appvendorai.com/midias`):

- Card de erro no lugar da grade: "Houve uma falha ao consultar a Biblioteca. Missing or invalid authorization header".
- Toast vermelho: "Biblioteca indisponível — Missing or invalid authorization header".
- Resto da tela (menu lateral, cabeçalho, categorias) normalmente renderizado, como se a sessão estivesse ativa.

## 2. Diagnóstico (com evidência)

1. A única origem do texto no repositório é `artifacts/api-server/src/middlewares/auth.ts:215`:
   `res.status(401).json({ error: "Missing or invalid authorization header" })`.
   `git grep "Missing or invalid authorization"` em todo o repositório retorna apenas essa linha — não vem de worker, proxy ou serviço externo.
2. Probe direto na produção, `2026-12-03 18:27 UTC`:
   - `curl https://app.appvendorai.com/api/tenants/teste/media/assets?limit=1` (sem header) → `401 {"error":"Missing or invalid authorization header"}`
   - mesma rota com `Authorization: Bearer abc.def.ghi` → `401 {"error":"Invalid or expired token"}`
   Ou seja: o texto do print só aparece quando a requisição chega **sem** o header `Authorization`. Token inválido/expirado produz outra mensagem — não era esse o caso.
3. Bundle publicado confere com o código do repositório: `MediaCenter-local-poN6ipwk.js` (deploy de `2026-12-03 18:20 UTC`) contém `function ge(t=!1){const s=localStorage.getItem("vendorai_token")??"";return{...s?{Authorization:...}`. Não há build antigo nem chave de token diferente em produção.
4. `ProtectedRoute` (`AppLegacy.tsx:398`) só renderiza a página com `token` **e** `user` em estado: `if (isLoading || !token || !user) return <Spinner/>`. Logo, no momento da montagem o token existia em memória.
5. Conclusão: o token existia no estado do React, mas **já não estava no `localStorage`** quando a Biblioteca chamou a API (a função lê o token em tempo de chamada). O `AuthContext` não escutava mudanças de `vendorai_token` vindas de outra aba. Cenários que produzem exatamente isso: logout (ou expiração confirmada) em outra aba do mesmo navegador, `/midias` aberto em nova aba durante limpeza de sessão, limpeza de dados do site com a aba aberta. O print mostra nove abas do mesmo app abertas, o que torna o caso multiaba o mais provável.

Lacunas confirmadas no código (antes deste lote):

- nenhum listener de `storage` para `vendorai_token` no frontend (`git grep addEventListener("storage")` só acha usos não relacionados);
- nenhum tratamento global de `401` nas chamadas `/api/*` feitas por `fetch` nativo — cada tela mostrava o erro cru em inglês e ficava travada naquele estado;
- a Biblioteca exibia literalmente `body.error` do backend.

## 3. Alterações

| Arquivo | Mudança |
| --- | --- |
| `artifacts/frontend/src/contexts/AuthContext.tsx` | (a) listener de `storage` para `vendorai_token`: se a chave desaparece em outra aba, encerra a sessão de forma controlada; se muda, a aba passa a usar a nova sessão. (b) `expireSession()`: limpa storage/estado, guarda o caminho atual em `vendorai_post_login_path` (retorno pós-login) e deixa aviso em `vendorai_session_notice`. (c) interceptor do `fetch` de `/api/*` detecta `401` e dispara `vendorai:unauthorized`; o handler confirma com `POST /api/auth/refresh` antes de encerrar (evita logout por 401 isolado durante deploy) e renova o token quando ele ainda vale. Rotas `/api/auth/*` que tratam o próprio 401 ficam de fora. |
| `artifacts/frontend/src/pages/MediaLibraryV2.tsx` | Não chama a API sem token; em `401` mostra "Sua sessão expirou. Entre novamente para abrir a Biblioteca." em português, sem toast com o texto cru do backend. |
| `artifacts/frontend/src/pages/Login.tsx` | Mostra o aviso de sessão encerrada (`consumeSessionNotice`) acima do formulário, explicando o retorno ao login. |
| `artifacts/frontend/src/contexts/sessionNotice.test.ts` | Teste do aviso (leitura, limpeza da chave e storage indisponível). |

Sem alteração de contrato de API, de banco, de storage ou de schemas. Nenhuma alteração em produção.

## 4. Validação executada

- `artifacts/frontend`: `vite build --config vite.config.ts` → **EXIT 0**, `✓ built in 1m 16s` (2026-12-03 19:34-19:35 -03).
- `vitest run src/contexts/sessionNotice.test.ts` → **2 testes, 2 passed** (2026-12-03 19:36 -03).
- `tsc -p tsconfig.json --noEmit` no checkout atual continua retornando erros **preexistentes** do lote A&B em andamento (`lib/api-client-react/dist` não construído → TS6305 + TS7006 em cascata, e `MediaLibraryV2.tsx:500` `unknown` em JSX antigo). Nenhum erro novo nos trechos alterados; `AuthContext.tsx` só aparece nas mesmas categorias TS6305/TS7006 já presentes antes.

## 5. O que não foi feito

- Homologação em navegador real (dois contextos/abas) e teste do fluxo completo de re-login — requer ambiente com usuário válido.
- Deploy/homologação na Contabo: o commit precisa passar pelo fluxo aprovado (`deploy-frontend-auto.sh`); nada foi promovido por conta deste relatório.
- Investigação de logs do servidor de produção: sem acesso SSH nesta sessão (`Permission denied (publickey,password)`).

## 6. Risco e rollback

Risco baixo: mudanças restritas ao frontend, sem alterar API/DB. Comportamento novo só dispara em `401`/remoção de token; o restante do fluxo de sessão (refresh em `/auth/me`, login, demo) permaneceu igual. Rollback: `git revert` do commit do lote e republicação do frontend anterior.

## 7. Próximo passo

Publicar o commit (PR para `main`), acompanhar `cat /opt/vendorai/deploy-state/last-frontend-status` e validar em `app.appvendorai.com/midias` com duas abas: (1) carregar a Biblioteca; (2) sair na segunda aba; (3) confirmar que a primeira vai para o login com o aviso de sessão e volta a `/midias` após entrar.
