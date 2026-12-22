import { describe, expect, it } from "vitest";
import { resolveRouteTenant } from "./resolve-route-tenant.js";

function request(tenantId: unknown, role = "tenant_admin") {
  return {
    user: { sub: "operator", tenantId: "hotel", platformRole: role } as Express.Request["user"],
    params: { tenantId },
    body: { tenantId: "other" },
    query: { tenantId: "other" },
  };
}

describe("tenant from authenticated route", () => {
  it("uses the current token scope despite body and query", () => {
    expect(resolveRouteTenant(request("hotel"))).toBe("hotel");
  });
  it("rejects missing identities", () => {
    expect(resolveRouteTenant({ params: { tenantId: "hotel" } })).toBeNull();
    const req = request("hotel");
    req.user!.sub = "";
    expect(resolveRouteTenant(req)).toBeNull();
  });
  it("denies ordinary administrators across tenants even on platform routes", () => {
    expect(resolveRouteTenant(request("other"))).toBeNull();
    expect(resolveRouteTenant(request("other"), "platform-admin")).toBeNull();
  });
  it("requires an explicit platform policy and role together", () => {
    const req = request("other", "super_admin");
    expect(resolveRouteTenant(req)).toBeNull();
    expect(resolveRouteTenant(req, "platform-admin")).toBe("other");
  });
  it("rejects non-scalar or empty parameters even on platform routes", () => {
    for (const value of [null, undefined, 1, ["hotel"], {}, "", " ", " hotel"]) {
      expect(resolveRouteTenant(request(value, "super_admin"), "platform-admin")).toBeNull();
    }
  });
});
