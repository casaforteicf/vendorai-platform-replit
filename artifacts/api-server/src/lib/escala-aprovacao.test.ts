import { describe, expect, it } from "vitest";
import { proximoStatus } from "./escala-aprovacao.js";

describe("proximoStatus", () => {
  it("aprova a partir de rascunho", () => {
    expect(proximoStatus("rascunho", "aprovar")).toEqual({ status: "aprovado" });
  });
  it("publica a partir de aprovado", () => {
    expect(proximoStatus("aprovado", "publicar")).toEqual({ status: "publicado" });
  });
  it("não publica rascunho", () => {
    expect(proximoStatus("rascunho", "publicar").erro).toMatch(/Aprove/);
  });
  it("não aprova publicado sem reabrir", () => {
    expect(proximoStatus("publicado", "aprovar").erro).toMatch(/Reabra/);
  });
  it("reabre para rascunho", () => {
    expect(proximoStatus("publicado", "reabrir")).toEqual({ status: "rascunho" });
  });
});
