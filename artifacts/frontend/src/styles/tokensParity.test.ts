import { describe, expect, it } from "vitest";
import { compareTokens, parseCssTokens, parseTsTokens, runParity } from "./tokensParity";

const tsFixture = `
export const VENDOR_BRAND = {
  colors: {
    primary: "#2563EB",
    canvas: "#F8FAFC",
    darkCanvas: "#0F172A",
  },
  radius: { sm: 8 },
} as const;
`;

const cssFixture = `
:root {
  --vendor-primary: #2563eb;
  --vendor-canvas: #f8fafc;
  --vendor-radius-sm: 8px;
}
.dark {
  --vendor-canvas: #0f172a;
}
`;

describe("parseTsTokens", () => {
  it("achata caminhos aninhados e normaliza valores", () => {
    const tokens = parseTsTokens(tsFixture);
    expect(tokens["colors.primary"]).toBe("#2563eb");
    expect(tokens["colors.darkCanvas"]).toBe("#0f172a");
    expect(tokens["radius.sm"]).toBe("8px");
  });
});

describe("parseCssTokens", () => {
  it("separa :root de .dark", () => {
    const css = parseCssTokens(cssFixture);
    expect(css.root["--vendor-primary"]).toBe("#2563eb");
    expect(css.dark["--vendor-canvas"]).toBe("#0f172a");
  });
});

describe("compareTokens", () => {
  it("passa quando TS e CSS concordam", () => {
    const result = compareTokens(parseTsTokens(tsFixture), parseCssTokens(cssFixture));
    expect(result.issues).toEqual([]);
    expect(result.checked).toBeGreaterThan(0);
  });

  it("acusa valor divergente", () => {
    const css = parseCssTokens(cssFixture.replace("--vendor-primary: #2563eb", "--vendor-primary: #1d4ed8"));
    const result = compareTokens(parseTsTokens(tsFixture), css);
    expect(result.ok).toBe(false);
    expect(result.issues.some((issue) => issue.kind === "value-mismatch")).toBe(true);
  });

  it("acusa variável ausente no CSS", () => {
    const css = parseCssTokens(cssFixture.replace("--vendor-canvas: #f8fafc;", ""));
    const result = compareTokens(parseTsTokens(tsFixture), css);
    expect(result.issues.some((issue) => issue.kind === "missing-in-css")).toBe(true);
  });
});

describe("paridade real do repositório", () => {
  it("tokens.ts e theme.css estão sincronizados", () => {
    const result = runParity();
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);
  });
});
