import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const files = [
  "../routes/arch_ai_render_legacy.ts",
  "../routes/render.ts",
  "./arqdor-render-video.ts",
];

describe("Arqdor commercial usage key", () => {
  it("uses the canonical arqdor.ai key accepted by commercial_product_profiles", () => {
    for (const file of files) {
      const source = readFileSync(new URL(file, import.meta.url), "utf8");
      expect(source).toContain('"arqdor.ai"');
      expect(source).not.toContain('"vendor.arqdor"');
    }
  });
});
