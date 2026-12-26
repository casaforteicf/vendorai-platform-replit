import { confirmar } from "@/components/ab/Confirmar";
// FichaTecnica.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, Save, X, ChefHat, ClipboardList, Pencil } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import {
  atualizarFicha,
  criarFicha,
  excluirFicha,
  listarFichas,
  mensagemDoErro,
  type AbAuth,
  type FichaTecnica as FichaSalva,
} from '@/lib/ab/client';
import RestaurantModulesNav from '../RestaurantModulesNav';

type Unidade = 'g' | 'ml' | 'un';

interface Insumo {
  id: string;
  nome: string;
  quantidade: string;
  unidade: Unidade;
  fatorCorrecao: string;
}

const novoInsumo = (): Insumo => ({
  id: crypto.randomUUID(),
  nome: '',
  quantidade: '',
  unidade: 'g',
  fatorCorrecao: '1',
});

export default function FichaTecnica() {
  const { user, token } = useAuth();
  const tenantId = user?.tenantId ?? '';
  const auth = useMemo<AbAuth>(() => ({ token: token ?? '', tenantId }), [token, tenantId]);

  const [editorAberto, setEditorAberto] = useState(false);
  const [busca, setBusca] = useState('');
  const [nomePrato, setNomePrato] = useState('');
  const [rendimento, setRendimento] = useState('');
  const [modoPreparo, setModoPreparo] = useState('');
  const [insumos, setInsumos] = useState<Insumo[]>([novoInsumo()]);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [fichas, setFichas] = useState<FichaSalva[]>([]);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [carregandoLista, setCarregandoLista] = useState(false);

  const carregarFichas = useCallback(async () => {
    if (!tenantId || !token) return;
    setCarregandoLista(true);
    try {
      setFichas(await listarFichas(auth));
    } catch (falha) {
      setErro(`Não foi possível carregar as fichas: ${mensagemDoErro(falha)}`);
    } finally {
      setCarregandoLista(false);
    }
  }, [auth, tenantId, token]);

  useEffect(() => {
    void carregarFichas();
  }, [carregarFichas]);

  const atualizarInsumo = (id: string, campo: keyof Insumo, valor: string) => {
    setInsumos((prev) =>
      prev.map((i) => (i.id === id ? { ...i, [campo]: valor } : i))
    );
  };

  const adicionarInsumo = () => {
    setInsumos((prev) => [...prev, novoInsumo()]);
  };

  const removerInsumo = (id: string) => {
    setInsumos((prev) => prev.filter((i) => i.id !== id));
  };

  const salvar = async () => {
    setErro(null);
    setAviso(null);

    if (!tenantId) {
      setErro('Sessão sem hotel identificado. Entre novamente.');
      return;
    }

    const nome = nomePrato.trim();
    const porcoes = Number(rendimento);
    if (!nome) {
      setErro('Informe o nome do prato.');
      return;
    }
    if (!Number.isFinite(porcoes) || porcoes <= 0) {
      setErro('Informe o rendimento em porções (maior que zero).');
      return;
    }

    // A API recusa ficha sem insumo e insumo repetido: barra aqui para o erro
    // sair no campo, não como 422 genérico.
    const incompletos = insumos.filter(
      (i) => !i.nome.trim() || !(Number(i.quantidade) > 0),
    );
    if (insumos.length === 0 || incompletos.length > 0) {
      setErro('Todo insumo precisa de nome e quantidade maior que zero.');
      return;
    }
    const nomes = insumos.map((i) => i.nome.trim().toLowerCase());
    if (new Set(nomes).size !== nomes.length) {
      setErro('Há insumo repetido na ficha.');
      return;
    }

    setEnviando(true);
    try {
      const corpo = {
        nome,
        rendimentoPorcoes: porcoes,
        modoPreparo: modoPreparo.trim() || null,
        insumos: insumos.map((i) => ({
          insumoNome: i.nome.trim(),
          unidadeBase: i.unidade,
          quantidadePorPorcao: Number(i.quantidade),
          fatorCorrecao: Number(i.fatorCorrecao) || 1,
        })),
      };
      if (editandoId) {
        await atualizarFicha(auth, editandoId, corpo);
        setAviso(`Ficha "${nome}" atualizada.`);
      } else {
        await criarFicha(auth, corpo);
        setAviso(`Ficha "${nome}" salva.`);
      }
      cancelar();
      await carregarFichas();
    } catch (falha) {
      setErro(mensagemDoErro(falha));
    } finally {
      setEnviando(false);
    }
  };

  const cancelar = () => {
    setEditorAberto(false);
    setEditandoId(null);
    setNomePrato('');
    setRendimento('');
    setModoPreparo('');
    setInsumos([novoInsumo()]);
  };

  const editar = (ficha: FichaSalva) => {
    setEditorAberto(true);
    setEditandoId(ficha.id);
    setNomePrato(ficha.nome);
    setRendimento(String(Number(ficha.rendimentoPorcoes)));
    setModoPreparo(ficha.modoPreparo ?? '');
    setInsumos(ficha.insumos.map((insumo) => ({
      id: crypto.randomUUID(),
      nome: insumo.insumoNome,
      quantidade: String(Number(insumo.quantidadePorPorcao)),
      unidade: insumo.unidadeBase,
      fatorCorrecao: String(Number(insumo.fatorCorrecao)),
    })));
    setErro(null);
    setAviso(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const excluir = async (ficha: FichaSalva) => {
    if (!(await confirmar(`Excluir a ficha "${ficha.nome}"?`))) return;
    setErro(null);
    try {
      await excluirFicha(auth, ficha.id);
      if (editandoId === ficha.id) cancelar();
      setAviso('Ficha excluída.');
      await carregarFichas();
    } catch (falha) {
      setErro(mensagemDoErro(falha));
    }
  };

  const termo = busca.trim().toLocaleLowerCase('pt-BR');
  const fichasVisiveis = fichas.filter((ficha) =>
    ficha.nome.toLocaleLowerCase('pt-BR').includes(termo)
    || ficha.insumos.some((insumo) => insumo.insumoNome.toLocaleLowerCase('pt-BR').includes(termo)),
  );
  const abrirNova = () => {
    cancelar();
    setErro(null);
    setAviso(null);
    setEditorAberto(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen bg-muted/40">
      <div className="mx-auto w-full max-w-screen-2xl p-3 sm:p-6">
        <RestaurantModulesNav />
        {/* Cabeçalho */}
        <div className="my-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-11 h-11 rounded-xl bg-indigo-600 text-white shadow-md shadow-indigo-200">
              <ChefHat className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-foreground">
                Fichas técnicas
              </h1>
              <p className="text-sm text-muted-foreground">
                Receitas, rendimento, preparo e ingredientes
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a href="/hotelaria/restaurante/catalogo" className="text-sm underline">Revisar originais</a>
            <a href="/hotelaria/restaurante/importar?tipo=receitas" className="text-sm underline">Outros formatos</a>
            <a href="/hotelaria/restaurante/receitas/importar" className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-card text-indigo-700 text-sm font-medium ring-1 ring-indigo-200 hover:bg-indigo-50">
              Importar PDF
            </a>
            <button
            type="button"
            onClick={abrirNova}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-medium shadow-sm shadow-indigo-200 hover:bg-indigo-700 active:bg-indigo-800 transition-colors"
          >
            <Plus className="w-4 h-4" />
            Nova Receita
            </button>
          </div>
        </div>

        {!editorAberto && (erro || aviso) ? <p role={erro ? 'alert' : 'status'} className="rounded-xl border bg-card p-3 text-sm">{erro ?? aviso}</p> : null}
        {editorAberto ? <div className="bg-card rounded-2xl shadow-sm shadow-gray-200 ring-1 ring-gray-100 overflow-hidden">
          {/* Seção: Dados Gerais */}
          <div className="p-6 border-b border-border">
            <div className="flex items-center gap-2 mb-4">
              <ClipboardList className="w-5 h-5 text-indigo-600" />
              <h2 className="text-base font-semibold text-foreground">
                {editandoId ? 'Editar ficha técnica' : 'Nova ficha técnica'}
              </h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-foreground mb-1.5">
                  Nome do Prato
                </label>
                <input
                  type="text"
                  value={nomePrato}
                  onChange={(e) => setNomePrato(e.target.value)}
                  placeholder="Ex.: Risoto de Cogumelos"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-border bg-muted/40 text-sm text-foreground placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 focus:bg-card transition"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-foreground mb-1.5">
                  Rendimento (porções)
                </label>
                <input
                  type="number"
                  min={1}
                  value={rendimento}
                  onChange={(e) => setRendimento(e.target.value)}
                  placeholder="Ex.: 4"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-border bg-muted/40 text-sm text-foreground placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 focus:bg-card transition"
                />
              </div>
            </div>
          </div>

          {/* Seção: Modo de preparo */}
          <div className="p-6 border-b border-border">
            <div className="flex items-center gap-2 mb-3">
              <ChefHat className="w-5 h-5 text-indigo-600" />
              <h2 className="text-base font-semibold text-foreground">Modo de preparo</h2>
            </div>
            <textarea
              value={modoPreparo}
              onChange={(e) => setModoPreparo(e.target.value)}
              rows={6}
              placeholder="Descreva o preparo, a ordem dos ingredientes, tempo de forno e finalização."
              className="w-full px-3.5 py-2.5 rounded-lg border border-border bg-muted/40 text-sm text-foreground placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 focus:bg-card transition"
            />
            <p className="mt-2 text-xs text-muted-foreground">O texto é salvo na ficha e sai na impressão da receita.</p>
          </div>

          {/* Seção: Insumos */}
          <div className="p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-foreground">
                Insumos
              </h2>
              <button
                type="button"
                onClick={adicionarInsumo}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 transition-colors"
              >
                <Plus className="w-4 h-4" />
                Adicionar Insumo
              </button>
            </div>

            <div className="overflow-x-auto rounded-xl ring-1 ring-gray-100">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-muted/40 text-muted-foreground">
                    <th className="text-left font-medium px-4 py-3">Insumo</th>
                    <th className="text-left font-medium px-4 py-3 w-32">Quantidade</th>
                    <th className="text-left font-medium px-4 py-3 w-28">Unidade</th>
                    <th className="text-left font-medium px-4 py-3 w-32">Fator de Correção</th>
                    <th className="w-14 px-2 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {insumos.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                        Nenhum insumo adicionado. Clique em "Adicionar Insumo".
                      </td>
                    </tr>
                  )}
                  {insumos.map((insumo) => (
                    <tr key={insumo.id} className="hover:bg-muted/40/60">
                      <td className="px-4 py-3">
                        <input
                          type="text"
                          value={insumo.nome}
                          onChange={(e) => atualizarInsumo(insumo.id, 'nome', e.target.value)}
                          placeholder="Ex.: Arroz arbóreo"
                          className="w-full px-2.5 py-1.5 rounded-md border border-border bg-card text-sm text-foreground placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 transition"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={insumo.quantidade}
                          onChange={(e) => atualizarInsumo(insumo.id, 'quantidade', e.target.value)}
                          placeholder="0"
                          className="w-full px-2.5 py-1.5 rounded-md border border-border bg-card text-sm text-foreground placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 transition"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <select
                          value={insumo.unidade}
                          onChange={(e) => atualizarInsumo(insumo.id, 'unidade', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-md border border-border bg-card text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 transition"
                        >
                          <option value="g">g</option>
                          <option value="ml">ml</option>
                          <option value="un">un</option>
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="number"
                          min={1}
                          step="0.01"
                          value={insumo.fatorCorrecao}
                          onChange={(e) => atualizarInsumo(insumo.id, 'fatorCorrecao', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-md border border-border bg-card text-sm text-foreground placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 transition"
                        />
                      </td>
                      <td className="px-2 py-3 text-center">
                        <button
                          type="button"
                          onClick={() => removerInsumo(insumo.id)}
                          className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-muted-foreground hover:text-red-600 dark:text-red-300 hover:bg-red-500/10 transition-colors"
                          title="Remover insumo"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Footer de Ações */}
          <div className="px-6 py-4 bg-muted/40 border-t border-border flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={cancelar}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-card text-foreground text-sm font-medium ring-1 ring-gray-200 hover:bg-muted/40 transition-colors"
            >
              <X className="w-4 h-4" />
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void salvar()}
              disabled={enviando}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-medium shadow-sm shadow-indigo-200 hover:bg-indigo-700 active:bg-indigo-800 transition-colors disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {enviando ? 'Salvando…' : 'Salvar Ficha Técnica'}
            </button>
          </div>

          {(erro || aviso) && (
            <div
              role={erro ? 'alert' : 'status'}
              className={`px-6 py-3 text-sm border-t ${
                erro
                  ? 'bg-red-500/10 border-red-500/30 text-red-800 dark:text-red-300'
                  : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
              }`}
            >
              {erro ?? aviso}
            </div>
          )}
        </div> : null}

        {/* Fichas já cadastradas (GET /ab/fichas-tecnicas) */}
        <div className="bg-card rounded-2xl shadow-sm shadow-gray-200 ring-1 ring-gray-100 mt-6 overflow-hidden">
          <div className="px-6 py-4 border-b border-border flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ClipboardList className="w-5 h-5 text-indigo-600" />
              <h2 className="text-base font-semibold text-foreground">Fichas cadastradas</h2>
            </div>
            <span className="text-xs text-muted-foreground">
              {carregandoLista ? 'Carregando…' : `${fichas.length} ficha(s)`}
            </span>
          </div>

          <div className="border-b p-4">
            <label className="block text-sm font-medium" htmlFor="buscar-ficha">Buscar por receita ou ingrediente</label>
            <input id="buscar-ficha" type="search" value={busca} onChange={(e) => setBusca(e.target.value)} className="mt-1 w-full max-w-lg rounded-lg border bg-background px-3 py-2" />
          </div>
          {!carregandoLista && fichasVisiveis.length === 0 && (
            <p className="px-6 py-8 text-center text-sm text-muted-foreground">
              {fichas.length ? 'Nenhuma ficha encontrada para essa busca.' : 'Nenhuma ficha cadastrada.'}
            </p>
          )}

          {fichasVisiveis.length > 0 && (
            <ul className="grid gap-px bg-border md:grid-cols-2 2xl:grid-cols-3">
              {fichasVisiveis.map((ficha) => (
                <li key={ficha.id} className="min-w-0 bg-card px-5 py-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm font-semibold text-foreground">{ficha.nome}</p>
                    <p className="text-xs text-muted-foreground">
                      rende {Number(ficha.rendimentoPorcoes)} porção(ões) · {ficha.insumos.length} insumo(s)
                    </p>
                  </div>
                  <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
                    {ficha.insumos
                      .map(
                        (insumo) =>
                          `${insumo.insumoNome} ${Number(insumo.quantidadePorPorcao)}${insumo.unidadeBase}`,
                      )
                      .join(' · ')}
                  </p>
                  {ficha.modoPreparo && (
                    <p className="mt-2 line-clamp-2 whitespace-pre-line text-xs text-muted-foreground">
                      <strong>Preparo:</strong> {ficha.modoPreparo}
                    </p>
                  )}
                  <div className="mt-2 flex gap-2">
                    <button type="button" onClick={() => editar(ficha)} className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs text-foreground hover:bg-muted/40">
                      <Pencil className="h-3 w-3" /> Editar
                    </button>
                    <button type="button" onClick={() => void excluir(ficha)} className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs text-red-700 dark:text-red-300 hover:bg-red-500/10">
                      <Trash2 className="h-3 w-3" /> Excluir
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

      </div>
    </div>
  );
}
