/**
 * P1 — auditoria Arqdor 03/12/2026 (ARQ-001/003/020).
 *
 * Concilia o orçamento legado (arch_orcamento_itens) com o motor persistido
 * (arch_budgets/arch_budget_items). A importação é idempotente: um projeto só
 * recebe o orçamento de migração uma vez, e o marcador fica em `notes`.
 */
export const LEGACY_BUDGET_MARKER = "[migração legado 2026-12]";

export interface LegacyBudgetItemRow {
  id: string;
  projeto_id: string;
  categoria?: string | null;
  descricao: string;
  quantidade?: string | number | null;
  unidade?: string | null;
  valor_unitario?: string | number | null;
  valor_total?: string | number | null;
  fornecedor?: string | null;
  produto_id?: string | null;
  gerado_por_ia?: boolean | null;
}

export interface MappedBudgetItem {
  item: string;
  description: string | null;
  type: "product" | "service";
  quantity: number;
  unit: string;
  materialValue: number;
  laborValue: number;
  totalMaterial: number;
  totalLabor: number;
  total: number;
  supplierName: string | null;
  productName: string | null;
  sortOrder: number;
}

function positiveNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * Converte uma linha legada em item do motor novo, sem perder quantidade nem
 * valor. Quando só existe valor total, o unitário é derivado da quantidade.
 */
export function mapLegacyBudgetItem(row: LegacyBudgetItemRow, sortOrder: number): MappedBudgetItem {
  const quantity = positiveNumber(row.quantidade) || 1;
  const explicitUnit = positiveNumber(row.valor_unitario);
  const total = positiveNumber(row.valor_total);
  const unitValue = explicitUnit || (total > 0 ? total / quantity : 0);
  const category = String(row.categoria ?? "").toLowerCase();
  const isService = /servi|m[ãa]o de obra|instala/.test(category);
  return {
    item: String(row.descricao ?? "").trim() || "Item sem descrição",
    description: row.categoria ?? null,
    type: isService ? "service" : "product",
    quantity,
    unit: String(row.unidade ?? "un").trim() || "un",
    materialValue: isService ? 0 : unitValue,
    laborValue: isService ? unitValue : 0,
    totalMaterial: isService ? 0 : unitValue * quantity,
    totalLabor: isService ? unitValue * quantity : 0,
    total: unitValue * quantity,
    supplierName: row.fornecedor ?? null,
    productName: row.produto_id ?? null,
    sortOrder,
  };
}

export function sumMappedItems(items: MappedBudgetItem[]): { material: number; labor: number; total: number } {
  return items.reduce(
    (acc, item) => ({
      material: acc.material + item.totalMaterial,
      labor: acc.labor + item.totalLabor,
      total: acc.total + item.total,
    }),
    { material: 0, labor: 0, total: 0 },
  );
}
