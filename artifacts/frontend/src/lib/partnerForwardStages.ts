/**
 * Seletor de etapa de destino no encaminhamento entre empresas
 * (lote REDE-DE-PARCEIROS — Fase 2).
 */

export type ForwardStageOption = { key: string; label: string; ordem?: number | null };

export function forwardStageMemoryKey(partnershipId: string): string {
  return `vendorai:forward-stage:${partnershipId}`;
}

/**
 * Escolhe a etapa inicial do seletor:
 * 1. a última usada nesta parceria (memória local), se ainda existir;
 * 2. a etapa sugerida pelo mapeamento automático;
 * 3. vazio (o usuário escolhe).
 */
export function pickInitialTargetStage(input: {
  remembered?: string | null;
  suggested?: string | null;
  available: ForwardStageOption[];
}): string {
  const available = new Set(input.available.map((stage) => stage.key));
  if (input.remembered && available.has(input.remembered)) return input.remembered;
  if (input.suggested && available.has(input.suggested)) return input.suggested;
  return "";
}

export function readRememberedStage(partnershipId: string, storage: Pick<Storage, "getItem"> | null): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(forwardStageMemoryKey(partnershipId));
  } catch {
    return null;
  }
}

export function saveRememberedStage(partnershipId: string, stage: string, storage: Pick<Storage, "setItem"> | null): void {
  if (!storage || !stage) return;
  try {
    storage.setItem(forwardStageMemoryKey(partnershipId), stage);
  } catch {
    // Armazenamento indisponível (modo privado): seguir sem memória local.
  }
}
