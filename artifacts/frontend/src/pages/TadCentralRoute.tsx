import { useEffect, useState } from "react";
import {
  getGetTenantQueryKey,
  getGetBusinessProfileByTenantQueryKey,
  useGetBusinessProfileByTenant,
  useGetTenant,
} from "@workspace/api-client-react";
import { useAuth } from "@/contexts/AuthContext";
import TadCentral from "./TadCentral";
import type { LauncherModule } from "@/lib/adaptiveModuleLauncher";

type NavItem = { moduleKey?: string; key?: string; isEnabled?: boolean };
const MAPPING: Record<string, LauncherModule> = {
  leads: "crm", prospector: "prospector", campaigns: "marketing", content: "marketing", scheduler: "agenda", arch: "arqdor",
  hotelaria: "hotelaria", hotel: "hotelaria", hotel_operations: "hotelaria",
  obras: "obras", financeiro: "erp", praca_ai: "marketplace_casa", settings: "configuracoes", analytics: "inteligencia",
  sdr: "agentes_ia",
  dashboard: "suporte",
};
/**
 * TAD central: tenant users require both commercial entitlement and verified
 * permission. Platform Superadmin sees the entire launcher inventory through
 * the presentation-only policy in TadCentral; backend guards remain unchanged.
 */
export default function TadCentralRoute() {
  const { user, token, tenantOverride } = useAuth();
  const [checked, setChecked] = useState<{
    tenantId: string; token: string; attempt: number;
    enabled: LauncherModule[]; permitted: LauncherModule[]; failed: boolean;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const tenantId = user?.tenantId ?? "";
  const verified = checked && checked.tenantId === tenantId && checked.token === token &&
    checked.attempt === attempt ? checked : null;

  // Nome da empresa para o seletor de tenant — mesma fonte do SidebarLayout.
  const tenantQuery = useGetTenant(tenantId, {
    query: { queryKey: getGetTenantQueryKey(tenantId), enabled: !!tenantId && !!token, staleTime: 5 * 60_000 },
  });
  const businessProfileQuery = useGetBusinessProfileByTenant(tenantId, {
    query: { queryKey: getGetBusinessProfileByTenantQueryKey(tenantId), enabled: !!tenantId && !!token, staleTime: 5 * 60_000 },
  });
  const companyName =
    businessProfileQuery.data?.nomeFantasia?.trim() ||
    businessProfileQuery.data?.razaoSocial?.trim() ||
    tenantQuery.data?.name?.trim() ||
    tenantOverride?.name ||
    (user as { tenantName?: string | null } | null)?.tenantName?.trim() ||
    undefined;

  useEffect(() => {
    // Superadmin inventories every environment, even without a selected tenant.
    // Authorization to access data remains with the destination API/routes.
    setChecked(null);
    if (user?.platformRole === "super_admin" || !tenantId || !token) return;
    const controller = new AbortController();
    Promise.all([
      fetch(`/api/tenants/${encodeURIComponent(tenantId)}/nav-modules`, {
        headers: { Authorization: `Bearer ${token}` }, signal: controller.signal,
      }),
      fetch(`/api/tenants/${encodeURIComponent(tenantId)}/tad-effective-modules`, {
        headers: { Authorization: `Bearer ${token}` }, signal: controller.signal,
      }),
    ]).then(async ([modulesResponse, rightsResponse]) => {
      if (!modulesResponse.ok || !rightsResponse.ok) throw new Error("Access verification failed");
      const modules: unknown = await modulesResponse.json();
      const rights: unknown = await rightsResponse.json();
      if (!Array.isArray(modules) || !rights || typeof rights !== "object" ||
          !("permittedModuleKeys" in rights) || !Array.isArray(rights.permittedModuleKeys)) {
        throw new Error("Invalid access verification data");
      }
      const enabledKeys = modules.filter((item: NavItem) => item.isEnabled === true)
        .map((item: NavItem) => MAPPING[item.moduleKey ?? item.key ?? ""])
        .filter((key): key is LauncherModule => Boolean(key));
      const permittedKeys = rights.permittedModuleKeys
        .filter((key: unknown): key is string => typeof key === "string")
        .map((key: string) => MAPPING[key])
        .filter((key): key is LauncherModule => Boolean(key));
      if (!controller.signal.aborted) {
        setChecked({ tenantId, token, attempt, failed: false,
          enabled: [...new Set(enabledKeys)], permitted: [...new Set(permittedKeys)] });
      }
    }).catch(() => {
      if (!controller.signal.aborted) {
        setChecked({ tenantId, token, attempt, failed: true, enabled: [], permitted: [] });
      }
    });
    return () => controller.abort();
  }, [tenantId, user?.platformRole, token, attempt]);
  return (
    <>
      {verified?.failed && <div role="alert" className="mx-auto max-w-7xl px-4 pt-4 text-sm text-destructive">
        Não foi possível conferir os serviços habilitados. Nenhum acesso adicional foi liberado.{" "}
        <button type="button" className="underline" onClick={() => setAttempt(n => n + 1)}>Tentar novamente</button>
      </div>}
      <TadCentral audience="business" enabledModules={verified?.enabled ?? []}
        permittedModules={verified?.permitted ?? []}
        checkingAccess={!verified && user?.platformRole !== "super_admin"}
        accessFailed={verified?.failed}
        companyName={companyName} />
    </>
  );
}
