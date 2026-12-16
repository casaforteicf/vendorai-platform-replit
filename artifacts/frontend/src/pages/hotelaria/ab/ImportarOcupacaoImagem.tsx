import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { Image as ImageIcon, Loader2, Save } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { type AbAuth } from "@/lib/ab/client";
import { abFetch, mensagemApi } from "@/lib/ab/http";
import { AbPage, botaoClass, botaoPrimarioClass, Campo, Card, inputClass, TabelaVazia } from "@/components/ab/AbPage";

/**
 * Importação da ocupação por imagem.
 *
 * A IA lê a foto/print; a tabela vem para revisão e SÓ é gravada após
 * confirmação. Zero impresso é zero; célula ausente fica nula. Previsão já
 * existente não é sobrescrita sem a opção explícita.
 */

type Linha = {
  data: string;
  adultos: number | null;
  criancas: number | null;
  uh: number | null;
  chegadas: number | null;
  saidas: number | null;
  funcionarios: number | null;
  refeicoesRefeitorio: number | null;
  eventos: number | null;
  visitantes: number | null;
  dayUse: number | null;
  passantes: number | null;
  jantarExtra: number | null;
  total: number | null;
  observacao: string | null;
};

type Previa = {
  linhas: Linha[];
  avisos: string[];
  pendencias: string[];
  confianca: number | null;
  resumo: { linhas: number; pessoas: number; pico: number; diasComZero: number };
};

const CAMPOS: Array<{ chave: keyof Linha; rotulo: string }> = [
  { chave: "adultos", rotulo: "Adultos" },
  { chave: "criancas", rotulo: "Crianças" },
  { chave: "uh", rotulo: "UH" },
  { chave: "chegadas", rotulo: "Chegadas" },
  { chave: "saidas", rotulo: "Saídas" },
  { chave: "funcionarios", rotulo: "Funcionários" },
  { chave: "refeicoesRefeitorio", rotulo: "Refeições refeitório" },
  { chave: "eventos", rotulo: "Eventos" },
  { chave: "visitantes", rotulo: "Visitantes" },
  { chave: "dayUse", rotulo: "Day use (almoço)" },
  { chave: "passantes", rotulo: "Passantes" },
  { chave: "jantarExtra", rotulo: "Jantar extra" },
];

function numeroOuNulo(valor: string): number | null {
  const limpo = valor.trim();
  if (!limpo) return null;
  const numero = Number(limpo);
  return Number.isFinite(numero) && numero >= 0 ? Math.round(numero) : null;
}

function lerCsvDiario(texto:string):Previa {
  const [cabecalho,...dados]=texto.trim().split(/\r?\n/);
  if(!/^data[;,]uh[;,]adultos?[;,](chd|crianças)[;,]total$/i.test(cabecalho??""))
    throw new Error("Use as colunas Data, UH, Adulto, CHD e Total, nessa ordem.");
  if(!dados.length||dados.length>60)throw new Error("Envie de 1 a 60 dias.");
  const datas=new Set<string>();
  const linhas=dados.map((linha,i)=>{
    const [dia,...campos]=linha.split(/[;,]/).map(v=>v.trim());
    const data=(dia??"").replace(/^(\d{2})\/(\d{2})\/(\d{4})$/,"$3-$2-$1");
    if(!/^\d{4}-\d{2}-\d{2}$/.test(data)||!Number.isFinite(Date.parse(data))||new Date(data).toISOString().slice(0,10)!==data||datas.has(data))
      throw new Error("Data inválida ou repetida na linha "+(i+2));
    datas.add(data);
    if(campos.length!==4||campos.some(v=>!/^\d+$/.test(v)||Number(v)>100000))
      throw new Error("Confira os números na linha "+(i+2));
    const uh=Number(campos[0]),adultos=Number(campos[1]),criancas=Number(campos[2]),total=Number(campos[3]);
    if(adultos+criancas!==total)throw new Error("Total divergente em "+dia);
    return {data,uh,adultos,criancas,total,chegadas:null,saidas:null,funcionarios:null,refeicoesRefeitorio:null,eventos:null,visitantes:null,dayUse:null,passantes:null,jantarExtra:null,observacao:null};
  });
  return {linhas,avisos:[],pendencias:[],confianca:null,resumo:{linhas:linhas.length,pessoas:linhas.reduce((s,l)=>s+l.total,0),pico:Math.max(...linhas.map(l=>l.total)),diasComZero:linhas.filter(l=>!l.total).length}};
}

export default function ImportarOcupacaoImagem({ embutido = false, aoImportar }: { embutido?: boolean; aoImportar?: (data?: string) => void } = {}) {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [tenantId, token]);
  const entrada = useRef<HTMLInputElement>(null);

  const [arquivo, setArquivo] = useState<File | null>(null);
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [sobrescrever, setSobrescrever] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const [segundos, setSegundos] = useState(0);
  useEffect(() => {
    if (!carregando) return;
    const inicio = Date.now();
    const relogio = window.setInterval(() => setSegundos(Math.floor((Date.now() - inicio) / 1000)), 1000);
    return () => window.clearInterval(relogio);
  }, [carregando]);

  function atualizarLinha(data: string, mudanca: Partial<Linha>) {
    setPrevia((atual) => atual ? { ...atual, linhas: atual.linhas.map((linha) => (linha.data === data ? { ...linha, ...mudanca } : linha)) } : atual);
  }

  async function ler() {
    if (!arquivo || carregando || salvando) return;
    if (arquivo.size > 10 * 1024 * 1024 || !arquivo.size) {
      setErro("Selecione um arquivo não vazio de até 10 MB.");
      return;
    }
    setSegundos(0);
    setErro(null);
    setAviso(null);
    setPrevia(null);
    setCarregando(true);
    try {
      if(arquivo.name.toLowerCase().endsWith(".csv")){
        setPrevia(lerCsvDiario(await arquivo.text()));
        setAviso("CSV conferido. Revise os dias antes de confirmar a gravação.");
        return;
      }
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Não foi possível ler a imagem."));
        reader.readAsDataURL(arquivo);
      });
      const resposta = await abFetch<Previa>(auth, "/ocupacao/importar-imagem/previa", {
        method: "POST",
        body: JSON.stringify({ imagemBase64: base64, nomeArquivo: arquivo.name }),
      }, {
        limiteMs: 120_000,
        mensagem: "A leitura excedeu 2 minutos. Nenhum dado foi gravado. Tente novamente com o mesmo arquivo ou envie o relatório em partes.",
      });
      setPrevia(resposta);
      setAviso("Imagem lida. Revise a tabela e confirme; nada foi gravado ainda.");
    } catch (falha) {
      const status = (falha as { status?: number } | null)?.status;
      setErro(status === 504 || status === 524
        ? "O servidor excedeu o tempo de leitura. Nada foi gravado. Tente novamente ou envie o relatório em partes."
        : mensagemApi(falha));
    } finally {
      setCarregando(false);
    }
  }

  async function gravar() {
    if (!previa) return;
    setErro(null);
    setAviso(null);
    setSalvando(true);
    try {
      const resposta = await abFetch<{ gravadas: number; preservadas: string[]; mensagem: string }>(auth, "/ocupacao/importar-imagem", {
        method: "POST",
        body: JSON.stringify({
          linhas: previa.linhas.map((linha) => ({
            data: linha.data,
            adultos: linha.adultos,
            criancas: linha.criancas,
            uh: linha.uh,
            chegadas: linha.chegadas,
            saidas: linha.saidas,
            funcionarios: linha.funcionarios,
            refeicoesRefeitorio: linha.refeicoesRefeitorio,
            eventos: linha.eventos,
            visitantes: linha.visitantes,
            dayUse: linha.dayUse,
            passantes: linha.passantes,
            jantarExtra: linha.jantarExtra,
          })),
          sobrescrever,
          origemArquivo: arquivo?.name,
        }),
      });
      setAviso(resposta.mensagem);
      if (resposta.gravadas > 0) aoImportar?.(previa.linhas[0]?.data);
    } catch (falha) {
      setErro(mensagemApi(falha));
    } finally {
      setSalvando(false);
    }
  }

  const conteudo = (
    <>
      <Card titulo="1. Enviar relatório" descricao="PNG, JPG, WEBP, PDF ou CSV diário (Data, UH, Adulto, CHD, Total), até 10 MB. Zero impresso é zero; célula ilegível fica pendente.">
        <div className="flex flex-wrap items-end gap-3">
          <Campo label="Arquivo do relatório">
            <input
              ref={entrada}
              type="file"
              disabled={carregando || salvando}
              accept="image/png,image/jpeg,image/webp,application/pdf,.pdf,text/csv,.csv"
              className={inputClass}
              onChange={(evento) => {
                setArquivo(evento.target.files?.[0] ?? null);
                setPrevia(null);
                setErro(null);
                setAviso(null);
              }}
            />
          </Campo>
          <button type="button" className={botaoPrimarioClass} disabled={!arquivo || carregando || salvando} onClick={() => void ler()}>
            {carregando ? <Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> : <ImageIcon className="mr-1 inline h-4 w-4" />}
            {carregando ? "Lendo arquivo…" : "Ler arquivo"}
          </button>
          {carregando && <p role="status" className="pb-2 text-sm">Preparando prévia · {segundos}s. A leitura pode levar até 2 minutos. Mantenha esta tela aberta.</p>}
          {arquivo ? <p className="pb-2 text-xs text-muted-foreground">{arquivo.name} · {(arquivo.size / 1024).toFixed(0)} KB</p> : null}
        </div>
      </Card>

      {previa ? (
        <Card
          titulo="2. Revisar e confirmar"
          descricao={`${previa.resumo.linhas} linha(s) · ${previa.resumo.pessoas} pessoas no período · pico ${previa.resumo.pico} · ${previa.resumo.diasComZero} dia(s) com zero confirmado.`}
          acoes={
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={sobrescrever} onChange={(evento) => setSobrescrever(evento.target.checked)} />
                Sobrescrever dias já lançados
              </label>
              <button type="button" className={botaoPrimarioClass} disabled={salvando || previa.linhas.length === 0} onClick={() => void gravar()}>
                <Save className="mr-1 inline h-4 w-4" /> {salvando ? "Gravando…" : "Confirmar e gravar"}
              </button>
            </div>
          }
        >
          {previa.pendencias.length > 0 ? (
            <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-medium">Pendências — não preenchidas automaticamente:</p>
              <ul className="mt-1 list-disc pl-5">{previa.pendencias.map((item) => <li key={item}>{item}</li>)}</ul>
            </div>
          ) : null}
          {previa.avisos.length > 0 ? (
            <ul className="mb-3 list-disc rounded-lg border bg-muted/30 p-3 pl-8 text-sm text-muted-foreground">
              {previa.avisos.map((item) => <li key={item}>{item}</li>)}
            </ul>
          ) : null}

          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-sm">
              <thead className="text-left text-muted-foreground">
                <tr><th className="p-2">Data</th>{CAMPOS.map((campo) => <th key={campo.chave} className="p-2">{campo.rotulo}</th>)}<th className="p-2">Total</th></tr>
              </thead>
              <tbody>
                {previa.linhas.length === 0 ? <TabelaVazia colunas={CAMPOS.length + 2} mensagem="Nenhuma linha reconhecida. Tente uma imagem mais nítida." /> : previa.linhas.map((linha) => (
                  <tr key={linha.data} className="border-t">
                    <td className="p-2 font-mono">{linha.data}</td>
                    {CAMPOS.map((campo) => (
                      <td key={campo.chave} className="p-2">
                        <input
                          type="number"
                          min={0}
                          className={`${inputClass} w-24`}
                          value={linha[campo.chave] === null ? "" : String(linha[campo.chave])}
                          placeholder="—"
                          aria-label={`${campo.rotulo} ${linha.data}`}
                          onChange={(evento) => atualizarLinha(linha.data, { [campo.chave]: numeroOuNulo(evento.target.value) } as Partial<Linha>)}
                        />
                      </td>
                    ))}
                    <td className="p-2 tabular-nums">{linha.total ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Conferência: o total é o informado no documento; campos vazios ficam nulos e não apagam o que já estava lançado.</p>
        </Card>
      ) : null}
    </>
  );
  if (embutido) return <section className="space-y-4">
    {erro ? <p role="alert" className="text-sm text-destructive">{erro}</p> : null}
    {aviso ? <p role="status" className="text-sm">{aviso}</p> : null}
    {conteudo}
  </section>;
  return <AbPage titulo="Importar ocupação por imagem" descricao="Envie foto, print ou PDF do relatório. Revise antes de gravar." erro={erro} aviso={aviso} carregando={carregando && !previa}
    acoes={<Link href="/hotelaria/restaurante/ocupacao" className={botaoClass}>Voltar para Ocupação</Link>}>{conteudo}</AbPage>;
}
