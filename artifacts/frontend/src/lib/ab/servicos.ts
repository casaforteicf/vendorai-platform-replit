import { useEffect, useState } from "react";
import { type AbAuth } from "./client";
import { abFetch } from "./http";

export type ServicoRefeicaoConfig = {
  chave: "cafe_manha" | "lanche_manha" | "almoco" | "lanche_tarde" | "jantar" | "refeitorio" | "refeitorio_noite" | "evento";
  rotulo: string;
  horario: string | null;
  ativo: boolean;
};

export const SERVICOS_REFEICAO_PADRAO: ServicoRefeicaoConfig[] = [
  { chave: "cafe_manha", rotulo: "Café da manhã", horario: null, ativo: true },
  { chave: "lanche_manha", rotulo: "Temático 11h", horario: "11:00", ativo: true },
  { chave: "almoco", rotulo: "Almoço", horario: null, ativo: true },
  { chave: "lanche_tarde", rotulo: "Temático 17h", horario: "17:00", ativo: true },
  { chave: "jantar", rotulo: "Jantar", horario: null, ativo: true },
  { chave: "refeitorio", rotulo: "Refeitório diurno", horario: null, ativo: true },
  { chave: "refeitorio_noite", rotulo: "Refeitório noturno", horario: null, ativo: true },
  { chave: "evento", rotulo: "Eventos", horario: null, ativo: true },
];

export function servicosRefeicaoPadrao(): ServicoRefeicaoConfig[] {
  return SERVICOS_REFEICAO_PADRAO.map((item) => ({ ...item }));
}

export function useServicosRefeicao(auth: AbAuth) {
  const [servicos, setServicos] = useState<ServicoRefeicaoConfig[]>(servicosRefeicaoPadrao());
  const [carregado, setCarregado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);
  useEffect(() => {
    let ativo = true;
    setCarregado(false);
    setErro(null);
    if (!auth.token || !auth.tenantId) {
      setErro("Sessão sem hotel ou autenticação. Verifique o acesso.");
      setCarregado(true);
      return;
    }
    abFetch<{ servicos: ServicoRefeicaoConfig[] }>(auth, "/servicos-refeicao")
      .then((resposta) => {
        if (!Array.isArray(resposta?.servicos)) throw new Error("Resposta inválida");
        if (ativo) { setServicos(resposta.servicos); setErro(null); }
      })
      .catch(() => { if (ativo) { setServicos(servicosRefeicaoPadrao()); setErro("Não foi possível carregar os serviços do hotel."); } })
      .finally(() => { if (ativo) setCarregado(true); });
    return () => { ativo = false; };
  }, [auth.token, auth.tenantId, tentativa]);
  return { servicos, carregado, erro, recarregar: () => setTentativa((valor) => valor + 1) };
}

export async function salvarServicosRefeicao(auth: AbAuth, servicos: ServicoRefeicaoConfig[]) {
  return abFetch<{ servicos: ServicoRefeicaoConfig[] }>(auth, "/servicos-refeicao", {
    method: "PUT",
    body: JSON.stringify({ servicos }),
  });
}

export function nomeRefeicao(servicos: ServicoRefeicaoConfig[], chave: string): string {
  return servicos.find((item) => item.chave === chave)?.rotulo ?? chave;
}
