/**
 * Motivo visível para botão desabilitado no estúdio de vídeo.
 *
 * A auditoria de 2026-12-01 mostrou que vários botões ficavam apagados sem
 * dizer o porquê ("Analisar e sugerir", "Exportar MP4", transcrição). Botão
 * apagado sem motivo é lido como sistema quebrado.
 */

export interface AiAnalyzeState {
  hasClips: boolean;
  hasCaptions: boolean;
  analyzing: boolean;
}

export function aiAnalyzeDisabledReason(state: AiAnalyzeState): string | null {
  if (state.analyzing) return "Analisando a timeline agora…";
  if (!state.hasClips) return "Adicione pelo menos um clipe para a IA analisar.";
  if (!state.hasCaptions) return "Gere as legendas (aba Legendas → Transcrever) para a IA saber o que é falado e em qual segundo.";
  return null;
}

export interface ExportState {
  hasClips: boolean;
  processing: boolean;
}

export function exportDisabledReason(state: ExportState): string | null {
  if (!state.hasClips) return "Adicione pelo menos um clipe para exportar.";
  if (state.processing) return "Já existe uma exportação/transcrição em andamento. Aguarde terminar.";
  return null;
}

export interface CaptionsState {
  hasClips: boolean;
  processing: boolean;
}

export function captionsDisabledReason(state: CaptionsState): string | null {
  if (!state.hasClips) return "Adicione um clipe com fala para transcrever.";
  if (state.processing) return "Processamento em andamento. Aguarde terminar para transcrever.";
  return null;
}
