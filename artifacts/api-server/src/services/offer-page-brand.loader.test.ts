import { afterEach, describe, expect, it, vi } from "vitest";
import { pool } from "@workspace/db";
import { loadBrandProfileSource } from "./offer-page-brand";

describe("isolamento do contexto autorizado", () => {
  afterEach(() => vi.restoreAllMocks());

  it("consulta marca, mídia, contato e perfil sempre pelo tenant pedido", async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    vi.spyOn(pool, "query").mockImplementation((async (sql: string, params?: unknown[]) => {
      calls.push({ sql: String(sql), params: params ?? [] });
      const text = String(sql);
      if (/FROM tenants/.test(text)) {
        return {
          rowCount: 1,
          rows: [{
            id: "tenant-b",
            name: "Hotel B",
            nome_empresa: "Hotel B",
            logo_url: null,
            cor_primaria: "#7C2D12",
            segmento: "Hotelaria",
            site: "https://hotelb.com.br",
            descricao: null,
          }],
        };
      }
      if (/FROM business_profiles/.test(text)) return { rowCount: 0, rows: [] };
      if (/FROM media_brand_video_kits/.test(text)) return { rowCount: 0, rows: [] };
      if (/FROM whatsapp_connections/.test(text)) return { rowCount: 0, rows: [] };
      if (/FROM media_assets/.test(text)) return { rowCount: 0, rows: [] };
      return { rowCount: 0, rows: [] };
    }) as never);

    const source = await loadBrandProfileSource("tenant-b");
    expect(source.tenant.id).toBe("tenant-b");
    expect(calls).toHaveLength(5);
    expect(calls.every((call) => call.params[0] === "tenant-b")).toBe(true);
    expect(calls.some((call) => /media_brand_video_kits/.test(call.sql))).toBe(true);
    expect(calls.some((call) => /whatsapp_connections/.test(call.sql))).toBe(true);
  });
});
