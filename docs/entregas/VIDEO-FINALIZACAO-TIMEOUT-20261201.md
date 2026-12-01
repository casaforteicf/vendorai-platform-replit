# VIDEO-FINALIZACAO-TIMEOUT — finalização audiovisual não fica mais presa

Atualização: 2026-12-01. Branch: `fix/video-finalizacao-timeout`.
Estado: **implementado e validado por build** (API e frontend `EXIT 0`). Entra no ciclo de deploy.

## 1. Sintoma reportado

Print da tela **Edição e finalização profissional → Finalização audiovisual**
(roteiro, locução, música, mixagem): o botão fica em **“Finalizando…”** e o texto
**“Convertendo para MP4 e salvando na Biblioteca…”** não termina.

## 2. Causa provável

O job `video_edit` roda `ffmpeg` **sem limite de tempo** (`execFile` sem `timeout`).
Se a conversão do WebM gravado no navegador travar (arquivo grande, codec,
filtro de áudio), o job continua `running` para sempre:

- o backend nunca grava `status: "error"`;
- o frontend faz polling por até 7,5 min e só então mostra “excedeu o tempo
  esperado”, sem o motivo real.

## 3. Correções

| # | Correção | Arquivo |
|---|---|---|
| F1 | `runFfmpeg()` com **timeout de 4 min + SIGKILL** e mensagem clara (“excedeu 4 minutos, tente trecho menor/vídeo com áudio”), incluindo as **últimas linhas do stderr** quando o ffmpeg falha | `routes/video_processing.ts` |
| F2 | Mesmo limite na composição com trilha (`video_compose`) | `routes/media_video_compose.ts` |
| F3 | Polling mostra **segundos decorridos** e avisa que o servidor interrompe em 4 min; teto de espera alinhado ao backend | `components/video/VideoAudioStudioPanel.tsx` |

## 4. Validação

| Verificação | Resultado |
|---|---|
| `node build.mjs` | **EXIT 0** |
| `vite build` | **EXIT 0** |

O comportamento em si (conversão real) só é observável com o vídeo do usuário na
tela — o próximo passo é repetir a finalização e ler a mensagem, que agora diz o
motivo em vez de girar para sempre.

## 5. Se ainda falhar, o que a mensagem vai dizer

- **“excedeu 4 minutos e foi interrompida”** → vídeo longo/pesado ou ffmpeg travado no arquivo;
- **“Falha ao converter o vídeo: …”** → trecho do erro do ffmpeg (codec/áudio);
- **“Não foi possível salvar a versão final”** → falha no upload para a API;
- **“Falha ao converter o vídeo final”** → erro registrado pelo job no servidor.

## 6. Mesma proteção na exportação da timeline (Exportar MP4)

O `pollJob` do editor de timeline esperava até **12 minutos** (180 × 4 s) sem
mostrar tempo; agora:

- mostra **segundos decorridos**;
- teto alinhado ao timeout de 4 min do servidor (erro claro em vez de espera cega);
- mensagem de erro sugere projeto menor / áudio dos clipes.
