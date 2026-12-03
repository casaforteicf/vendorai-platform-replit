import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const navigate = vi.fn();

vi.mock("wouter", () => ({
  useLocation: () => ["/atividades/atrasadas", navigate],
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u1", tenantId: "t1" }, token: "token-teste" }),
}));

vi.mock("@workspace/api-client-react", () => ({
  useListTenantLeads: () => ({ data: [{ id: "l1", nome: "Lead Um", empresa: "Empresa Um" }] }),
  useListTenantUsers: () => ({ data: [{ id: "u1", name: "Ana" }] }),
  getListTenantLeadsQueryKey: () => ["leads"],
  getListTenantUsersQueryKey: () => ["users"],
}));

import OverdueActivities from "./OverdueActivities";

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

const overduePayload = [
  {
    id: "a1", leadId: "l1", dealId: "d1", titulo: "Ligar para o cliente",
    status: "pendente", dataVencimento: daysAgo(120), responsavelId: "u1",
    origem: "manual", origemEtapaKey: "proposta", createdAt: daysAgo(150), updatedAt: daysAgo(120),
  },
  {
    id: "a2", leadId: "l2", dealId: null, titulo: "Enviar orçamento",
    status: "pendente", dataVencimento: daysAgo(45), responsavelId: null,
    origem: "journey_next_best_action", origemEtapaKey: "qualificado", createdAt: daysAgo(60), updatedAt: daysAgo(45),
  },
];

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <OverdueActivities />
    </QueryClientProvider>,
  );
}

function mockFetch(responseFactory: () => Response) {
  // Cada tentativa recebe uma Response nova: o corpo só pode ser lido uma vez.
  vi.stubGlobal("fetch", vi.fn(async () => responseFactory()));
}

describe("OverdueActivities", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("lista atrasos com dias, responsável e sinaliza lead indisponível", async () => {
    mockFetch(() => new Response(JSON.stringify(overduePayload), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));

    renderPage();

    expect(await screen.findByText("Ligar para o cliente")).toBeInTheDocument();
    expect(screen.getByText("120 dias de atraso")).toBeInTheDocument();
    expect(screen.getByText("45 dias de atraso")).toBeInTheDocument();
    expect(screen.getByText("Ana")).toBeInTheDocument();
    expect(screen.getAllByText("Sem responsável").length).toBeGreaterThan(0);
    expect(screen.getByText("Lead arquivado/indisponível")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Atividades vencidas" })).toBeInTheDocument();
  });

  it("mostra erro explícito com HTTP e nova tentativa quando a API falha", async () => {
    mockFetch(() => new Response(JSON.stringify({ error: "Falha simulada" }), {
      status: 500,
      headers: { "Content-Type": "application/json", "x-request-id": "HML-OVERDUE-500" },
    }));

    renderPage();

    const alert = await screen.findByTestId("overdue-activities-error", {}, { timeout: 5000 });
    expect(alert).toHaveTextContent("Não foi possível carregar as atividades vencidas");
    expect(alert).toHaveTextContent("Falha simulada");
    expect(alert).toHaveTextContent("HTTP 500");
    expect(alert).toHaveTextContent("código HML-OVERDUE-500");
    expect(screen.getByRole("button", { name: /tentar novamente/i })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Ligar para o cliente")).not.toBeInTheDocument());
  });
});
