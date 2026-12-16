import type { AbAuth } from "./client";

/**
 * Cliente HTTP genérico do módulo A&B.
 *
 * O `client.ts` cobre os fluxos antigos com conversão snake_case ↔ camelCase.
 * Para as telas novas (dashboard, demanda, produção, estoque, financeiro,
 * alertas, configurações) o backend já responde em camelCase, então aqui só
 * concentramos: base URL com tenant, auth, erro legível e timeout.
 */

export type ErroApi = Error & { status?: number; campos?: string[] };

export function mensagemApi(erro: unknown): string {
  if (erro instanceof Error) return erro.message;
  return "Falha inesperada ao consultar a API.";
}

async function respostaJson<T>(resposta: Response): Promise<T> {
  const texto = await resposta.text();
  if (!resposta.ok) {
    let mensagem = `Falha (HTTP ${resposta.status})`;
    let campos: string[] | undefined;
    if (texto) {
      try {
        const corpo = JSON.parse(texto) as { error?: string; fields?: string[] };
        if (corpo.error) mensagem = corpo.error;
        campos = corpo.fields;
      } catch {
        mensagem = texto.slice(0, 300);
      }
    }
    const erro = new Error(mensagem) as ErroApi;
    erro.status = resposta.status;
    erro.campos = campos;
    throw erro;
  }
  return (texto ? JSON.parse(texto) : null) as T;
}

export async function abFetch<T>(
  auth: AbAuth,
  caminho: string,
  init: RequestInit = {},
  espera: { limiteMs: number; mensagem: string } = { limiteMs: 20_000, mensagem: "A consulta demorou demais. Tente novamente." },
): Promise<T> {
  if (!auth.token || !auth.tenantId) {
    throw new Error("Sessão sem hotel/token: recarregue a página.");
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), espera.limiteMs);
  try {
    const resposta = await fetch(
      `/api/tenants/${encodeURIComponent(auth.tenantId)}/ab${caminho}`,
      {
        ...init,
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${auth.token}`,
          ...(init.body ? { "Content-Type": "application/json" } : {}),
          ...(init.headers ?? {}),
        },
      },
    );
    return await respostaJson<T>(resposta);
  } catch (erro) {
    if ((erro as Error).name === "AbortError") throw new Error(espera.mensagem);
    throw erro;
  } finally {
    clearTimeout(timeout);
  }
}

export type Periodo = { inicio: string; fim: string };

export function hojeISO(): string {
  const agora = new Date();
  return new Date(agora.getTime() - agora.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

export function somarDias(iso: string, dias: number): string {
  const data = new Date(`${iso}T12:00:00Z`);
  data.setUTCDate(data.getUTCDate() + dias);
  return data.toISOString().slice(0, 10);
}

export function formatarDataBR(iso: string): string {
  if (!iso) return "—";
  const [ano, mes, dia] = iso.slice(0, 10).split("-");
  return `${dia}/${mes}/${ano}`;
}

export function formatarMoeda(valor: number | null | undefined): string {
  if (valor === null || valor === undefined || !Number.isFinite(valor)) return "Não apurado";
  return valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function formatarNumero(valor: number | null | undefined, casas = 0): string {
  if (valor === null || valor === undefined || !Number.isFinite(valor)) return "—";
  return valor.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
}

export function formatarHorario(valor: string | null | undefined): string {
  if (!valor) return "—";
  return valor.slice(0, 16).replace("T", " ");
}
