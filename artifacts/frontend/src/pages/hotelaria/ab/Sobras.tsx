import { abFetch } from "@/lib/ab/http";
import { useCallback, useEffect, useMemo, useState } from "react";
import RestaurantModulesNav from "@/pages/hotelaria/RestaurantModulesNav";
import { useAuth } from "@/contexts/AuthContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatarDataBR, hojeISO } from "@/lib/ab/datas";
import {
  criarSobra,
  listarInsumos,
  mensagemDoErro,
  type AbAuth,
  type InsumoCatalogo,
  type SobraInput,
} from "@/lib/ab/client";

/**
 * Controle de sobras e desperdício — A&B.
 *
 * Tela de registro do fechamento do dia: para cada insumo preparado, quanto sobrou,
 * por quê, e uma foto como evidência. O peso/motivo vão para a API
 * (`POST /ab/sobras`) — um POST por insumo; se um falhar, os outros seguem e só os
 * que não gravaram ficam na tela.
 *
 * A foto ainda NÃO é enviada: falta o endpoint de upload (storage R2). O nome do
 * arquivo fica só na tela — por isso a coluna aparece com o aviso de pendência.
 *
 * Decisão: o motivo é obrigatório quando há peso. "Sobrou 3 kg" sem motivo não vira
 * ação nenhuma; o motivo é o que separa erro de produção (treinar equipe) de sobra de
 * buffet (ajustar a quantidade) de validade vencida (ajustar compra/estoque).
 */

const MOTIVOS = [
  { valor: "erro_producao", rotulo: "Erro de produção" },
  { valor: "sobra_buffet", rotulo: "Sobra de buffet" },
  { valor: "validade_vencida", rotulo: "Validade vencida" },
] as const;

type Motivo = (typeof MOTIVOS)[number]["valor"];

type Linha = {
  insumoId: string;
  insumoNome: string;
  /** Texto do input — vazio significa "sem sobra", não "zero registrado". */
  pesoKg: string;
  motivo: Motivo | "";
  foto: string | null;
};

/** Uma linha por ingrediente do catálogo do Restaurante (API). */
function linhasDe(insumos: InsumoCatalogo[]): Linha[] {
  return insumos.map((insumo) => ({
    insumoId: insumo.id,
    insumoNome: insumo.nome,
    pesoKg: "",
    motivo: "",
    foto: null,
  }));
}

const NUMERO = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });

function paraKg(texto: string): number {
  const valor = Number(texto.trim().replace(",", "."));
  return Number.isFinite(valor) && valor > 0 ? valor : 0;
}

export default function Sobras() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? "";
  const auth = useMemo<AbAuth>(() => ({ token: token ?? "", tenantId }), [token, tenantId]);

  const [data, setData] = useState(hojeISO());
  const [insumos, setInsumos] = useState<InsumoCatalogo[]>([]);
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [busca, setBusca] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const linhasFiltradas = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    if (!termo) return linhas;
    return linhas.filter((linha) => linha.insumoNome.toLowerCase().includes(termo));
  }, [busca, linhas]);

  const comSobra = linhas.filter((linha) => paraKg(linha.pesoKg) > 0);
  const totalKg = comSobra.reduce((soma, linha) => soma + paraKg(linha.pesoKg), 0);

  function atualizar(insumoId: string, parcial: Partial<Linha>) {
    setLinhas((atual) =>
      atual.map((linha) => (linha.insumoId === insumoId ? { ...linha, ...parcial } : linha)),
    );
  }

  const carregar = useCallback(async () => {
    if (!tenantId || !token) return;
    setCarregando(true);
    try {
      const catalogo = await listarInsumos(auth);
      setInsumos(catalogo);
      setLinhas(linhasDe(catalogo));
      setErro(null);
    } catch (falha) {
      setErro(`Não foi possível carregar os ingredientes: ${mensagemDoErro(falha)}`);
    } finally {
      setCarregando(false);
    }
  }, [auth, tenantId, token]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  function limpar() {
    setLinhas(linhasDe(insumos));
    setErro(null);
  }

  async function registrar(evento: React.FormEvent) {
    evento.preventDefault();
    setErro(null);
    setAviso(null);

    if (!tenantId) {
      setErro("Sessão sem hotel identificado. Entre novamente.");
      return;
    }
    if (!data) {
      setErro("Informe a data do registro.");
      return;
    }
    if (comSobra.length === 0) {
      setErro("Informe o peso da sobra de pelo menos um insumo.");
      return;
    }
    const semMotivo = comSobra.filter((linha) => !linha.motivo);
    if (semMotivo.length > 0) {
      setErro(`Informe o motivo da sobra de: ${semMotivo.map((l) => l.insumoNome).join(", ")}.`);
      return;
    }

    setEnviando(true);
    const gravadas: string[] = [];
    const falhas: string[] = [];

    // Um POST por insumo: o endpoint é por sobra, não em lote. Se um falhar,
    // os demais seguem e a tela mantém só os que não gravaram.
    for (const linha of comSobra) {
      const entrada: SobraInput = {
        data,
        insumoNome: linha.insumoNome,
        pesoKg: paraKg(linha.pesoKg),
        motivo: linha.motivo as string,
      };
      try {
        await criarSobra(auth, entrada);
        gravadas.push(linha.insumoId);
      } catch (falha) {
        falhas.push(`${linha.insumoNome}: ${mensagemDoErro(falha)}`);
      }
    }
    setEnviando(false);

    if (gravadas.length > 0) {
      // Mantém a data: o fechamento do dia costuma ser lançado em sequência.
      setLinhas((atual) =>
        atual.map((linha) =>
          gravadas.includes(linha.insumoId) ? { ...linha, pesoKg: "", motivo: "", foto: null } : linha,
        ),
      );
      setAviso(
        `${gravadas.length} sobra(s) registrada(s) em ${formatarDataBR(data)}${
          falhas.length > 0 ? ` — ${falhas.length} falhou(aram)` : ""
        }.`,
      );
    }
    if (falhas.length > 0) {
      setErro(`Falha ao registrar ${falhas.length} de ${comSobra.length}: ${falhas.join(" | ")}`);
    }
  }

  return (
    <main className="mx-auto max-w-5xl space-y-5 p-4 sm:p-8">
      <RestaurantModulesNav />

      <header className="space-y-1">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Hotelaria · A&amp;B
        </p>
        <h1 className="text-2xl font-semibold">Controle de Sobras e Desperdício</h1>
        <p className="text-sm text-muted-foreground">
          Registro do fechamento: o que sobrou de cada preparo, por quê, e a foto como evidência.
        </p>
      </header>
      <Pesagem key={auth.tenantId+data} auth={auth} data={data} setData={setData}/>

      <Card>
        <CardHeader className="gap-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>Registro do dia</CardTitle>
            <Badge variant="outline">{insumos.length} insumo(s) do catálogo</Badge>
          </div>
          <CardDescription>
            O peso e o motivo são gravados na API. O <strong>anexo ainda não é enviado</strong> —
            falta o endpoint de upload; o nome do arquivo fica só nesta tela.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <form onSubmit={registrar} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="data-sobras">
                  Data <span className="text-red-600 dark:text-red-300">*</span>
                </Label>
                <Input
                  id="data-sobras"
                  type="date"
                  value={data}
                  onChange={(e) => setData(e.target.value)}
                  aria-invalid={erro !== null && !data ? true : undefined}
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="total-sobras">Total com sobra</Label>
                <p
                  id="total-sobras"
                  className="flex h-10 items-center text-sm text-muted-foreground"
                >
                  {NUMERO.format(totalKg)} kg em {comSobra.length} de {linhas.length} insumo(s)
                </p>
              </div>
            </div>

            <div className="max-w-sm">
              <Label htmlFor="busca-sobras">Buscar ingrediente</Label>
              <Input
                id="busca-sobras"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Ex.: arroz"
                className="mt-1.5"
              />
            </div>

            {carregando && (
              <p className="py-4 text-center text-sm text-muted-foreground">Carregando ingredientes…</p>
            )}

            {!carregando && insumos.length === 0 && !erro && (
              <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                <p>Nenhum ingrediente cadastrado no Restaurante.</p>
                <p className="mt-1">
                  Cadastre em{" "}
                  <a href="/hotelaria/restaurante/ingredientes" className="font-medium text-primary underline">
                    Restaurante → Ingredientes
                  </a>{" "}
                  para registrar sobras.
                </p>
              </div>
            )}

            <Table>
              <TableCaption className="sr-only">
                Insumos do dia, peso da sobra, motivo e foto de evidência
              </TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Insumo</TableHead>
                  <TableHead>Peso da sobra (kg)</TableHead>
                  <TableHead>Motivo</TableHead>
                  <TableHead>Foto</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {linhasFiltradas.map((linha) => (
                  <TableRow key={linha.insumoId}>
                    <TableCell className="font-medium">{linha.insumoNome}</TableCell>

                    <TableCell>
                      <Input
                        type="number"
                        inputMode="decimal"
                        min={0}
                        step={0.01}
                        value={linha.pesoKg}
                        onChange={(e) => atualizar(linha.insumoId, { pesoKg: e.target.value })}
                        placeholder="0"
                        aria-label={`Peso da sobra de ${linha.insumoNome}`}
                        className="max-w-28"
                      />
                    </TableCell>

                    <TableCell>
                      <select
                        value={linha.motivo}
                        onChange={(e) =>
                          atualizar(linha.insumoId, { motivo: e.target.value as Motivo | "" })
                        }
                        aria-label={`Motivo da sobra de ${linha.insumoNome}`}
                        className="h-10 w-full min-w-40 rounded-md border bg-background px-3 text-sm"
                      >
                        <option value="">Selecione…</option>
                        {MOTIVOS.map((opcao) => (
                          <option key={opcao.valor} value={opcao.valor}>
                            {opcao.rotulo}
                          </option>
                        ))}
                      </select>
                    </TableCell>

                    <TableCell>
                      <div className="flex flex-wrap items-center gap-2">
                        <label
                          htmlFor={`foto-${linha.insumoId}`}
                          className="inline-flex cursor-pointer items-center rounded-md border border-border/80 bg-background/75 px-3 py-2 text-xs font-medium shadow-sm hover:bg-accent/70"
                        >
                          {linha.foto ? "Trocar foto" : "Anexar Foto"}
                        </label>
                        <input
                          id={`foto-${linha.insumoId}`}
                          type="file"
                          accept="image/*"
                          aria-label={`Foto de ${linha.insumoNome}`}
                          className="sr-only"
                          onChange={(e) => {
                            const arquivo = e.target.files?.[0];
                            atualizar(linha.insumoId, { foto: arquivo ? arquivo.name : null });
                            // Permite reescolher o mesmo arquivo depois de trocar.
                            e.target.value = "";
                          }}
                        />
                        {linha.foto && (
                          <span
                            className="max-w-40 truncate text-xs text-muted-foreground"
                            title={linha.foto}
                          >
                            {linha.foto}
                          </span>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            {aviso && (
              <p
                role="status"
                className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-900 dark:text-emerald-200"
              >
                {aviso}
              </p>
            )}

            {erro && (
              <p
                role="alert"
                className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-900 dark:text-red-200"
              >
                {erro}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button type="button" variant="outline" onClick={limpar} disabled={enviando}>
                Limpar
              </Button>
              <Button type="submit" disabled={enviando}>
                {enviando ? "Registrando…" : "Registrar Sobras"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}

function Pesagem({auth,data,setData}:{auth:AbAuth;data:string;setData:(d:string)=>void}){
  const [servico,setServico]=useState("almoco");
  const [pesos,setPesos]=useState(["","","",""]);
  const [msg,setMsg]=useState("");
  const [ocupado,setOcupado]=useState(false);
  const gramas=pesos.map(p=>/^\d+([.,]\d{1,3})?$/.test(p)?Math.round(Number(p.replace(",","."))*1000):NaN);
  const buffet=gramas.slice(0,3).reduce((a,b)=>a+b,0);
  const pratos=gramas[3]!;
  const kg=(g:number)=>Number.isFinite(g)?(g/1000).toLocaleString("pt-BR",{maximumFractionDigits:3})+" kg":"—";
  async function salvar(){
    setOcupado(true);
    try{
      await abFetch(auth,"/sobras/fechamento",{method:"POST",body:JSON.stringify({data,servico,gramas})});
      setMsg("Fechamento registrado em "+formatarDataBR(data)+" · Buffet "+kg(buffet)+" · Pratos "+kg(pratos));
      setPesos(["","","",""]);
    }catch(e){setMsg(mensagemDoErro(e));}finally{setOcupado(false);}
  }
  return <Card><CardHeader><CardTitle>Pesagem por serviço</CardTitle>
    <CardDescription>Informe o peso líquido em kg. Use 0 quando não houver retorno. Registre uma vez por serviço, sem repetir esses pesos por insumo.</CardDescription></CardHeader>
    <CardContent><fieldset disabled={ocupado} className="grid gap-3 sm:grid-cols-2" onChange={()=>setMsg("")}>
      <label>Dia<Input type="date" value={data} onChange={e=>setData(e.target.value)}/></label>
      <label>Serviço<select className="block w-full rounded-md border p-2" value={servico} onChange={e=>setServico(e.target.value)}>
      {Object.entries({cafe_manha:"Café da manhã",lanche_manha:"Lanche da manhã",almoco:"Almoço",lanche_tarde:"Lanche da tarde",jantar:"Jantar",refeitorio:"Refeitório",refeitorio_noite:"Refeitório à noite",evento:"Evento",outro:"Outro"}).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
      {["Buffet · proteínas","Buffet · acompanhamentos","Buffet · saladas","Pratos dos hóspedes · total"].map((l,i)=><label key={l}>{l}<Input inputMode="decimal" placeholder="0,000 kg" value={pesos[i]} onChange={e=>setPesos(pesos.map((p,j)=>i===j?e.target.value:p))}/></label>)}
      <p>Buffet {kg(buffet)} · Pratos {kg(pratos)} · Total {kg(buffet+pratos)}</p>
      <Button type="button" disabled={!data||!(buffet+pratos>0)} onClick={()=>void salvar()}>Registrar fechamento</Button>
    </fieldset>{msg && <p role="status">{msg}</p>}</CardContent></Card>;
}
