import { describe, expect, it } from "vitest";
import { evaluateTenantActor, hasRevisionConflict, parseRevisionToken } from "./arqdor-project-write-guards";

describe("Arqdor project write guards (P0)", () => {
  it("accepts a regular human tenant user", () => {
    expect(evaluateTenantActor({ sub: "u1", accessScope: "tenant", actorType: "human" })).toEqual({ allowed: true });
    expect(evaluateTenantActor({ sub: "u1" })).toEqual({ allowed: true });
  });

  it("rejects guest, workspace-scoped and AI/system actors", () => {
    expect(evaluateTenantActor({ sub: "u1", accessScope: "preprojeto" }))
      .toEqual({ allowed: false, reason: "scoped_token" });
    expect(evaluateTenantActor({ sub: "u1", accessScope: "obra" }))
      .toEqual({ allowed: false, reason: "scoped_token" });
    expect(evaluateTenantActor({ sub: "ai", actorType: "ai" }))
      .toEqual({ allowed: false, reason: "non_human" });
    expect(evaluateTenantActor({ sub: "system", actorType: "system" }))
      .toEqual({ allowed: false, reason: "non_human" });
    expect(evaluateTenantActor(undefined)).toEqual({ allowed: false, reason: "unauthenticated" });
  });

  it("parses weak and strong ETags but ignores malformed tokens", () => {
    expect(parseRevisionToken('W/"12345"')).toBe("12345");
    expect(parseRevisionToken('"12345"')).toBe("12345");
    expect(parseRevisionToken("12345")).toBe("12345");
    expect(parseRevisionToken("W/\"abc\"")).toBeNull();
    expect(parseRevisionToken("")).toBeNull();
    expect(parseRevisionToken(undefined)).toBeNull();
  });

  it("only reports conflict when the client sent an expectation", () => {
    expect(hasRevisionConflict(null, "10")).toBe(false); // legado: last write wins
    expect(hasRevisionConflict("10", "10")).toBe(false);
    expect(hasRevisionConflict("9", "10")).toBe(true);
    expect(hasRevisionConflict("10", null)).toBe(true);
  });
});
