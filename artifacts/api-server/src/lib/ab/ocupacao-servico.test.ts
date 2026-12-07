import { describe, expect, it } from "vitest";
import { dataBaseOcupacao, diaAnterior, servicoUsaDiaAnterior } from "./ocupacao-servico.js";

describe("ocupação que alimenta cada serviço (diária após as 15h)", () => {
  it("jantar e lanche da tarde usam os hóspedes do próprio dia", () => {
    expect(dataBaseOcupacao("2026-12-07", "jantar")).toBe("2026-12-07");
    expect(dataBaseOcupacao("2026-12-07", "lanche_tarde")).toBe("2026-12-07");
  });

  it("café, lanche da manhã e almoço usam quem dormiu na véspera", () => {
    expect(dataBaseOcupacao("2026-12-07", "cafe_manha")).toBe("2026-12-06");
    expect(dataBaseOcupacao("2026-12-07", "lanche_manha")).toBe("2026-12-06");
    expect(dataBaseOcupacao("2026-12-07", "almoco")).toBe("2026-12-06");
  });

  it("refeitório usa o próprio dia (colaborador não segue a diária)", () => {
    expect(dataBaseOcupacao("2026-12-07", "refeitorio")).toBe("2026-12-07");
    expect(dataBaseOcupacao("2026-12-07", "refeitorio_noite")).toBe("2026-12-07");
  });

  it("atravessa virada de mês e ano sem erro de fuso", () => {
    expect(dataBaseOcupacao("2027-01-01", "almoco")).toBe("2026-12-31");
    expect(dataBaseOcupacao("2026-03-01", "cafe_manha")).toBe("2026-02-28");
    expect(diaAnterior("2026-12-07")).toBe("2026-12-06");
  });

  it("rejeita data fora do formato ISO", () => {
    expect(() => dataBaseOcupacao("07/12/2026", "almoco")).toThrow("Data inválida");
  });

  it("classifica os serviços", () => {
    expect(servicoUsaDiaAnterior("almoco")).toBe(true);
    expect(servicoUsaDiaAnterior("jantar")).toBe(false);
  });
});
