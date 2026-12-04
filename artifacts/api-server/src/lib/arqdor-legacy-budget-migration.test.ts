import { describe, expect, it } from "vitest";
import { mapLegacyBudgetItem, sumMappedItems } from "./arqdor-legacy-budget-migration";

const base = {
  id: "legacy-1",
  projeto_id: "project-1",
  categoria: "Móveis",
  descricao: "Sofá 3 lugares",
  quantidade: "2",
  unidade: "un",
  valor_unitario: "1500.50",
  valor_total: "3001.00",
  fornecedor: "Fornecedor X",
};

describe("legacy budget migration mapping", () => {
  it("preserves quantity, unit and unit value for products", () => {
    const item = mapLegacyBudgetItem(base, 0);
    expect(item.quantity).toBe(2);
    expect(item.materialValue).toBe(1500.5);
    expect(item.totalMaterial).toBe(3001);
    expect(item.laborValue).toBe(0);
    expect(item.total).toBe(3001);
    expect(item.type).toBe("product");
  });

  it("derives the unit value from the total when only the total exists", () => {
    const item = mapLegacyBudgetItem({ ...base, valor_unitario: null, valor_total: "900", quantidade: "2" }, 1);
    expect(item.materialValue).toBe(450);
    expect(item.total).toBe(900);
  });

  it("classifies labor-like categories as service and keeps the value in labor", () => {
    const item = mapLegacyBudgetItem({ ...base, categoria: "Mão de obra / instalação", valor_unitario: "200" }, 2);
    expect(item.type).toBe("service");
    expect(item.materialValue).toBe(0);
    expect(item.laborValue).toBe(200);
    expect(item.totalLabor).toBe(400);
  });

  it("never loses rows with invalid numbers and sums totals consistently", () => {
    const item = mapLegacyBudgetItem({ ...base, quantidade: "abc", valor_unitario: null, valor_total: null }, 0);
    expect(item.quantity).toBe(1);
    expect(item.total).toBe(0);
    const totals = sumMappedItems([mapLegacyBudgetItem(base, 0), mapLegacyBudgetItem(base, 1)]);
    expect(totals.total).toBe(6002);
  });
});
