import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { DataLoadError } from "./DataLoadError";
import { ApiFailure } from "@/lib/apiFailure";

describe("DataLoadError", () => {
  it("mostra título, mensagem, status, endpoint e código de correlação", () => {
    render(
      <DataLoadError
        title="Não foi possível carregar os leads"
        error={new ApiFailure("Falha ao consultar", { status: 500, endpoint: "/api/tenants/x/leads", correlationId: "req-1" })}
        fallbackMessage="padrão"
        testId="load-error"
      />,
    );

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Não foi possível carregar os leads");
    expect(alert).toHaveTextContent("Falha ao consultar");
    expect(alert).toHaveTextContent("HTTP 500");
    expect(alert).toHaveTextContent("/api/tenants/x/leads");
    expect(alert).toHaveTextContent("código req-1");
  });

  it("oferece nova tentativa e desabilita o botão enquanto tenta", () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <DataLoadError
        title="Falhou"
        error={new Error("rede")}
        fallbackMessage="padrão"
        onRetry={onRetry}
        testId="load-error"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /tentar novamente/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(
      <DataLoadError
        title="Falhou"
        error={new Error("rede")}
        fallbackMessage="padrão"
        onRetry={onRetry}
        retrying
        testId="load-error"
      />,
    );
    expect(screen.getByRole("button", { name: /tentando/i })).toBeDisabled();
  });

  it("renderiza a variante compacta com o testId informado", () => {
    render(
      <DataLoadError
        compact
        title="Etapas indisponíveis"
        error={new Error("sem etapas")}
        fallbackMessage="padrão"
        testId="compact-error"
      />,
    );

    const alert = screen.getByTestId("compact-error");
    expect(alert).toHaveAttribute("role", "alert");
    expect(alert).toHaveTextContent("Etapas indisponíveis");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
