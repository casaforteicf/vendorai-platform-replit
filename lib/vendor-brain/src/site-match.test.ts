import { describe, expect, it } from "vitest";
import { siteMatchesCampaign } from "./media-plan-execution";

describe("siteMatchesCampaign", () => {
  it("casa pelo nome do site", () => {
    expect(siteMatchesCampaign({ name: "Pacotes Tiradentes 2027", slug: "pacotes-tiradentes" }, "Pacotes Tiradentes 2027")).toBe(true);
  });

  it("casa pelo slug", () => {
    expect(siteMatchesCampaign({ name: "LP", slug: "aj-termas-hotel" }, "AJ Termas Hotel")).toBe(true);
  });

  it("recusa site de outro negócio", () => {
    expect(siteMatchesCampaign({ name: "Assistência de notas", slug: "asuplicada-de-notas" }, "AJ Termas Hotel")).toBe(false);
  });
});
