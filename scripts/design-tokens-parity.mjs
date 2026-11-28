#!/usr/bin/env node
/* Runner de paridade de tokens (D-01).
 *
 * Uso: node scripts/design-tokens-parity.mjs [--json]
 * Sai 0 quando lib/vendor-brand/src/tokens.ts e theme.css concordam;
 * sai 1 quando há valor divergente ou ausente de um dos lados.
 *
 * Requer Node >= 24 (strip-types nativo) para importar o módulo .ts sem build.
 */

import { runParity, TOKEN_MAPPINGS } from "../artifacts/frontend/src/styles/tokensParity.ts";

const asJson = process.argv.includes("--json");

let result;
try {
  result = runParity();
} catch (error) {
  console.error(`[parity] falha ao ler tokens: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
}

if (asJson) {
  console.log(
    JSON.stringify(
      {
        ok: result.ok,
        checked: result.checked,
        mappings: TOKEN_MAPPINGS.length,
        issues: result.issues,
        cssOnlyCount: result.cssOnly.length,
      },
      null,
      2,
    ),
  );
} else {
  console.log(`[parity] ${result.checked} pares verificados · ${TOKEN_MAPPINGS.length} mapeamentos`);
  for (const issue of result.issues) {
    const detail =
      issue.kind === "value-mismatch"
        ? ` (ts=${issue.tsValue} css=${issue.cssValue})`
        : "";
    console.log(`[parity] ${issue.kind}: ${issue.name}${detail}`);
  }
  console.log(
    result.ok
      ? `[parity] OK — tokens.ts e theme.css sincronizados (${result.cssOnly.length} variáveis só no CSS, informativo)`
      : `[parity] FALHOU — ${result.issues.length} problema(s)`,
  );
}

process.exit(result.ok ? 0 : 1);
