import { describe, expect, it } from "vitest";
import { editableMetadataEntries, mergeLeadMetadata } from "./lead-metadata.js";

describe("mergeLeadMetadata", () => {
  const current = {
    prospectado_em: "2026-12-08T18:26:09.955Z",
    cargo: "Diretor",
    place_id: "ChIJ123",
    coldProspectDossier: { score: 80 },
    responsibilityHistory: [{ previousUserId: null }],
    socios: [{ nome: "Maria" }],
  };

  it("preserva chaves internas e remove apenas campo livre apagado", () => {
    const result = mergeLeadMetadata(current, [
      { key: "prospectado_em", value: "2026-12-08T18:26:09.955Z" },
      { key: "cnpj_situacao", value: "ATIVA" },
    ]);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.metadata).toMatchObject({
      place_id: "ChIJ123",
      coldProspectDossier: { score: 80 },
      responsibilityHistory: [{ previousUserId: null }],
      socios: [{ nome: "Maria" }],
      cnpj_situacao: "ATIVA",
    });
    expect(result.metadata).not.toHaveProperty("cargo");
    expect(result.removed).toBe(1);
    expect(result.added).toBe(1);
  });

  it("conta atualização quando o valor muda", () => {
    const result = mergeLeadMetadata(current, [
      { key: "prospectado_em", value: "2026-12-08T18:26:09.955Z" },
      { key: "cargo", value: "Sócio" },
    ]);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.updated).toBe(1);
    expect(result.metadata["cargo"]).toBe("Sócio");
  });

  it("recusa tentativa de sobrescrever chave do sistema", () => {
    const result = mergeLeadMetadata(current, [{ key: "place_id", value: "hack" }]);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("controlado pelo sistema");
  });

  it("recusa chave com caracteres inválidos e valor gigante", () => {
    expect(mergeLeadMetadata({}, [{ key: "campo com espaço", value: "x" }]).ok).toBe(false);
    expect(mergeLeadMetadata({}, [{ key: "ok", value: "x".repeat(2001) }]).ok).toBe(false);
    expect(mergeLeadMetadata({}, [{ key: "ok", value: "x" }]).ok).toBe(true);
  });

  it("ignora campos sem valor em vez de apagar tudo", () => {
    const result = mergeLeadMetadata({ cargo: "Diretor" }, [{ key: "cargo", value: "  " }]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.metadata).not.toHaveProperty("cargo");
  });
});

describe("editableMetadataEntries", () => {
  it("lista só o que a tela pode editar", () => {
    const entries = editableMetadataEntries({
      prospectado_em: "2026-12-08",
      place_id: "ChIJ",
      coldProspectDossier: { x: 1 },
      cargo: "Diretor",
      ativo: true,
    });
    expect(entries).toEqual([
      { key: "prospectado_em", value: "2026-12-08" },
      { key: "cargo", value: "Diretor" },
      { key: "ativo", value: "true" },
    ]);
  });
});
