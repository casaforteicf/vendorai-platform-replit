# C1 — Login público

- **Rota:** `/login` (pública, sem shell autenticado)
- **Perfil:** anônimo
- **Config:** `design.config.json` → `C1`
- **Estados:** default, erro de validação, credencial inválida
- **Viewports/temas:** 360 / 768 / 1440 px × claro e escuro

## Dados de teste

- Credencial válida: usuário de homologação (`DESIGN_CAPTURE_EMAIL` / `DESIGN_CAPTURE_PASSWORD`).
- Credencial inválida: mesmo e-mail com senha incorreta.
- Submissão vazia: os dois campos em branco.

## Passos

1. Abrir `/login` sem sessão ativa.
2. Capturar o estado default.
3. Submeter o formulário vazio e capturar as mensagens.
4. Submeter senha incorreta e capturar o erro do servidor.
5. Repetir nos 3 viewports e nos 2 temas.
6. Percorrer a tela só com Tab e registrar a ordem e o foco.

## Critérios por dimensão

| Dim. | O que observar |
|---|---|
| D1 | fundo, borda, texto, foco e erro vêm de token; nenhum literal nos arquivos de login |
| D2 | usa `Input`, `Field`, `Button`; não há botão nem campo local |
| D3 | marca + título + ação "Entrar" visíveis sem rolar, uma ação primária |
| D4 | carregando no envio, erro de validação, erro de credencial, sucesso redireciona |
| D5 | rótulos persistentes, erro junto ao campo, "esqueci a senha" como link |
| D6 | foco visível, ordem de tab coerente, contraste AA, alvos ≥ 44 px |
| D7 | sem corte de conteúdo em 360; teclado virtual não cobre os campos |
| D8 | PT-BR simples; nenhum menu autenticado aparece; login é página-raiz, sem "Voltar" |

## Âncora visual

- Status: não capturada no D-01.
- Destino: `docs/design/evidencias/atual/C1-<viewport>-<tema>.png`.
- Commit de referência: o registrado no `manifest.json` da captura.

## Fora de escopo

Cadastro, SSO, recuperação de senha e convite — têm rotas próprias e cenário futuro.
