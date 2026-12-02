import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { describeApiFailure } from "@/lib/apiFailure";

type DataLoadErrorProps = {
  /** Título curto do que falhou, ex.: "Não foi possível carregar os leads". */
  title: string;
  error: unknown;
  fallbackMessage: string;
  onRetry?: () => void;
  retrying?: boolean;
  /** Variante compacta para banners dentro de cards/kanban. */
  compact?: boolean;
  testId?: string;
  className?: string;
};

/**
 * Estado explícito de falha de leitura.
 *
 * Regra de produto (auditoria CRM 02/12/2026): falha de API nunca pode ser
 * renderizada como lista vazia. Este componente mostra a mensagem, o status
 * HTTP, o endpoint e o código de correlação quando existirem, além do botão
 * de nova tentativa.
 */
export function DataLoadError({
  title,
  error,
  fallbackMessage,
  onRetry,
  retrying = false,
  compact = false,
  testId,
  className = "",
}: DataLoadErrorProps) {
  const failure = describeApiFailure(error, fallbackMessage);
  const details = [
    failure.status ? `HTTP ${failure.status}` : null,
    failure.endpoint ?? null,
    failure.correlationId ? `código ${failure.correlationId}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  if (compact) {
    return (
      <div
        role="alert"
        data-testid={testId}
        className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive ${className}`.trim()}
      >
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="font-semibold">{title}</p>
          <p className="break-words">{failure.message}</p>
          {details && <p className="font-mono text-[11px] opacity-80 break-words">{details}</p>}
        </div>
        {onRetry && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0"
            onClick={onRetry}
            disabled={retrying}
          >
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${retrying ? "animate-spin" : ""}`} aria-hidden="true" />
            {retrying ? "Tentando..." : "Tentar novamente"}
          </Button>
        )}
      </div>
    );
  }

  return (
    <div
      role="alert"
      data-testid={testId}
      className={`flex flex-col items-center gap-3 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-10 text-center text-sm text-destructive ${className}`.trim()}
    >
      <AlertTriangle className="h-6 w-6" aria-hidden="true" />
      <div className="space-y-1">
        <p className="font-semibold">{title}</p>
        <p className="max-w-md break-words">{failure.message}</p>
        {details && <p className="font-mono text-[11px] opacity-80 break-words">{details}</p>}
      </div>
      {onRetry && (
        <Button type="button" variant="outline" size="sm" onClick={onRetry} disabled={retrying}>
          <RefreshCw className={`mr-2 h-4 w-4 ${retrying ? "animate-spin" : ""}`} aria-hidden="true" />
          {retrying ? "Tentando..." : "Tentar novamente"}
        </Button>
      )}
    </div>
  );
}

export default DataLoadError;
