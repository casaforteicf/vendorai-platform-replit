import { afterEach, describe, expect, it, vi } from "vitest";
import { SESSION_EXPIRED_NOTICE, consumeSessionNotice } from "./AuthContext";

describe("aviso de sessão encerrada", () => {
  afterEach(() => {
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it("devolve o aviso gravado e limpa a chave para não repetir na próxima visita", () => {
    sessionStorage.setItem("vendorai_session_notice", SESSION_EXPIRED_NOTICE);

    expect(consumeSessionNotice()).toBe(SESSION_EXPIRED_NOTICE);
    expect(sessionStorage.getItem("vendorai_session_notice")).toBeNull();
    expect(consumeSessionNotice()).toBeNull();
  });

  it("não quebra quando o storage está indisponível", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage bloqueado");
    });

    expect(consumeSessionNotice()).toBeNull();
  });
});
