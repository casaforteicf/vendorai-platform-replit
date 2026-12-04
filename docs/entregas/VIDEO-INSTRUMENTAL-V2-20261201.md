# VIDEO-INSTRUMENTAL-V2 — base instrumental com muito mais qualidade

Atualização: 2026-12-01. Branch: `feat/instrumental-v2` (base `origin/main` `d85ff8bea`).
Estado: **implementado e validado** (4 testes + builds `EXIT 0`).

## 1. Contexto

O token `REPLICATE_API_TOKEN` **não está** no container de produção
(`vendorai-prod-api-final`) — conferido pelo solicitante. Ou seja: música por IA
(Replicate) fica indisponível até alguém configurar o token. Enquanto isso, o
botão de trilha entrega uma **base sintetizada**, que era o ponto fraco do áudio.

## 2. O que mudou no sintetizador

| Antes | Agora |
|---|---|
| Mix aditivo direto de senos (soava “cru” e fino) | **Arranjo por eventos**: pad com 3 osciladores desafinados + harmônicos, baixo com envelope, arpejo com decaimento e pan alternado, kick discreto nos humores `uplifting`/`elegant` |
| Sem espaço | **Reverb** (combs em paralelo + allpass) em 26% do mix |
| Corte seco no fim | Fade-in 0,8 s / fade-out 1,6 s + **limiter tanh** e normalização com headroom |
| 44,1 kHz estéreo | Mantido (WAV 16-bit) |

## 3. Validação

| Verificação | Resultado |
|---|---|
| `vitest` WAV (RIFF, 44,1 kHz, estéreo, duração exata) | **OK** |
| `vitest` headroom (pico entre 0,2 e 0,8 nos 3 humores; sem estouro) | **OK** |
| `vitest` determinismo e diferença por humor | **OK** |
| `vitest` limites (12 s mínimo, 60 s máximo, humor inválido → calm) | **OK** |
| `node build.mjs` / `vite build` | **EXIT 0** |

## 4. UI honesta

O botão do painel de finalização virou **“Gerar base instrumental”**, com tooltip
explicando que é síntese (sem IA) e que música real exige **Gerar IA** no editor
com provedor configurado.

## 5. Para ligar a música de verdade

Configurar no container da API (`vendorai-prod-api-final`) a variável
`REPLICATE_API_TOKEN` (ou `VENDORAI_MUSIC_WORKER_URL` + `VENDORAI_MUSIC_WORKER_SECRET`
para worker próprio) e recriar o container. O código já está pronto e testado
para os dois caminhos.
