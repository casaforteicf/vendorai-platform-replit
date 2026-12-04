import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("legacy budget reconciliation query", () => {
  it("casts uuid columns when joining with arch_projetos (text)", () => {
    const source = readFileSync(new URL("./arqdor-legacy-budget-migration.ts", import.meta.url), "utf8");
    expect(source).toContain("b.tenant_id::text = p.tenant_id");
    expect(source).toContain("b.project_id::text = p.id");
  });
});
