/**
 * Segmentação alimentar dos insumos do restaurante.
 *
 * Categoria representa o segmento usado por compras, estoque, produção e
 * briefing. Subcategoria identifica o alimento e, para proteínas, o animal,
 * espécie e corte. Categorias antigas ou rótulos de importação nunca vencem
 * uma classificação alimentar válida.
 */

export type CategoriaInsumo = {
  nome: string;
  subcategorias: string[];
};

const CORTES_BOVINOS = [
  "Bovinos — Acém",
  "Bovinos — Alcatra",
  "Bovinos — Ancho",
  "Bovinos — Assado de tira",
  "Bovinos — Bife de chorizo",
  "Bovinos — Contra-filé",
  "Bovinos — Costela",
  "Bovinos — Coxão duro",
  "Bovinos — Coxão mole",
  "Bovinos — Cupim",
  "Bovinos — Filé mignon",
  "Bovinos — Fraldinha",
  "Bovinos — Lagarto",
  "Bovinos — Maminha",
  "Bovinos — Músculo",
  "Bovinos — Paleta",
  "Bovinos — Patinho",
  "Bovinos — Peito",
  "Bovinos — Picanha",
  "Bovinos — Ponta de agulha",
  "Bovinos — Rabada",
  "Bovinos — Carne moída (corte a definir)",
] as const;

const CORTES_SUINOS = [
  "Suínos — Bisteca",
  "Suínos — Costela",
  "Suínos — Filé mignon suíno",
  "Suínos — Lombo",
  "Suínos — Panceta",
  "Suínos — Paleta",
  "Suínos — Pernil",
  "Suínos — Carne moída",
] as const;

const CORTES_AVES = [
  "Aves — Frango inteiro",
  "Aves — Peito",
  "Aves — Coxa",
  "Aves — Sobrecoxa",
  "Aves — Asa",
  "Aves — Moela",
  "Aves — Fígado",
  "Aves — Peru",
  "Aves — Chester",
] as const;

const PESCADOS = [
  "Pescados — Bacalhau",
  "Pescados — Carpa",
  "Pescados — Dourado",
  "Pescados — Merluza",
  "Pescados — Namorado",
  "Pescados — Robalo",
  "Pescados — Salmão",
  "Pescados — Sardinha",
  "Pescados — Tilápia",
  "Pescados — Atum",
] as const;

const FRUTOS_DO_MAR = [
  "Frutos do mar — Camarão",
  "Frutos do mar — Lula",
  "Frutos do mar — Mexilhão",
  "Frutos do mar — Polvo",
  "Frutos do mar — Mariscos",
] as const;

export const CATEGORIAS_INSUMO: CategoriaInsumo[] = [
  {
    nome: "Proteína",
    subcategorias: [
      "Bovinos — corte a definir",
      ...CORTES_BOVINOS,
      "Suínos — corte a definir",
      ...CORTES_SUINOS,
      "Aves — tipo/corte a definir",
      ...CORTES_AVES,
      "Pescados — espécie a definir",
      ...PESCADOS,
      "Frutos do mar — tipo a definir",
      ...FRUTOS_DO_MAR,
      "Tipo de proteína/corte a definir",
    ],
  },
  {
    nome: "Cereais e grãos",
    subcategorias: ["Arroz", "Milho", "Aveia", "Quinoa", "Trigo", "Cevada e outros cereais", "Outros grãos"],
  },
  {
    nome: "Leguminosas",
    subcategorias: ["Feijão carioca", "Feijão preto", "Lentilha", "Grão-de-bico", "Ervilha", "Outras leguminosas"],
  },
  {
    nome: "Verduras e legumes",
    subcategorias: ["Folhas", "Legumes e hortaliças", "Raízes e tubérculos", "Ervas e aromáticos", "Cogumelos"],
  },
  {
    nome: "Frutas",
    subcategorias: ["Frutas frescas", "Frutas secas", "Frutas em conserva"],
  },
  {
    nome: "Saladas",
    subcategorias: ["Saladas de folhas", "Saladas de legumes", "Saladas compostas", "Saladas de grãos"],
  },
  {
    nome: "Guarnições",
    subcategorias: ["Arroz e risotos", "Purês e tubérculos", "Farofas", "Polentas", "Legumes preparados", "Outras guarnições"],
  },
  {
    nome: "Massas e farináceos",
    subcategorias: ["Massas", "Massas recheadas", "Farinhas e amidos", "Pães e tortilhas"],
  },
  {
    nome: "Laticínios e ovos",
    subcategorias: ["Queijos", "Leite e derivados", "Ovos"],
  },
  {
    nome: "Frios e embutidos",
    subcategorias: ["Bacon e toucinho", "Presuntos e carnes curadas", "Salames", "Linguiças e embutidos", "Outros frios"],
  },
  {
    nome: "Molhos, temperos e conservas",
    subcategorias: ["Molhos e bases culinárias", "Condimentos e conservas", "Caldos e fundos", "Temperos secos"],
  },
  {
    nome: "Óleos e gorduras",
    subcategorias: ["Óleos vegetais", "Azeites", "Manteigas e gorduras"],
  },
  {
    nome: "Bebidas",
    subcategorias: ["Água", "Bebidas alcoólicas", "Cafés, chás e infusões", "Outras bebidas"],
  },
  {
    nome: "Doces e sobremesas",
    subcategorias: ["Bolos e tortas", "Doces e sobremesas", "Pães e confeitaria"],
  },
  {
    nome: "Produção interna",
    subcategorias: ["Bases e pré-preparos", "Preparações prontas"],
  },
];

export type Classificacao = {
  categoria: string;
  subcategoria: string | null;
  origem: "cadastro" | "nome";
};

export function normalizarNome(valor: string): string {
  return valor
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[-–—/]+/g, " ")
    .replace(/\s+/g, " ");
}

type Regra = { teste: RegExp; categoria: string; subcategoria: string };
const PROTEINA = "Proteína";
const CEREAIS = "Cereais e grãos";
const LEGUMINOSAS = "Leguminosas";
const VERDURAS = "Verduras e legumes";
const FRUTAS = "Frutas";
const SALADAS = "Saladas";
const GUARNICOES = "Guarnições";
const MASSAS = "Massas e farináceos";
const LATICINIOS = "Laticínios e ovos";
const FRIOS = "Frios e embutidos";
const MOLHOS = "Molhos, temperos e conservas";
const OLEOS = "Óleos e gorduras";
const BEBIDAS = "Bebidas";
const SOBREMESAS = "Doces e sobremesas";
const PRODUCAO = "Produção interna";

/** Preparações têm precedência sobre o ingrediente citado no nome. */
const REGRAS: Regra[] = [
  { teste: /^salada\b|\bsalada de\b/, categoria: SALADAS, subcategoria: "Saladas compostas" },
  { teste: /^(guarnicao|pure\b|farofa\b|polenta\b|risoto\b)|arroz (a|ao|com|de)\b|legumes assados/, categoria: GUARNICOES, subcategoria: "Outras guarnições" },
  { teste: /^arroz cozido$/, categoria: PRODUCAO, subcategoria: "Preparações prontas" },
  { teste: /caldo|fundo culinario/, categoria: MOLHOS, subcategoria: "Caldos e fundos" },

  { teste: /file mignon suino|lombo suino|bisteca suina/, categoria: PROTEINA, subcategoria: "Suínos — Filé mignon suíno" },
  { teste: /costelinha suina|costela suina/, categoria: PROTEINA, subcategoria: "Suínos — Costela" },
  { teste: /\bpanceta\b|barriga de porco/, categoria: PROTEINA, subcategoria: "Suínos — Panceta" },
  { teste: /\bpernil\b/, categoria: PROTEINA, subcategoria: "Suínos — Pernil" },
  { teste: /\blombo\b/, categoria: PROTEINA, subcategoria: "Suínos — Lombo" },
  { teste: /paleta suina/, categoria: PROTEINA, subcategoria: "Suínos — Paleta" },
  { teste: /carne suina moida|porco moido/, categoria: PROTEINA, subcategoria: "Suínos — Carne moída" },
  { teste: /\bsuino\b|\bporco\b|carne suina/, categoria: PROTEINA, subcategoria: "Suínos — corte a definir" },

  { teste: /\bacem\b/, categoria: PROTEINA, subcategoria: "Bovinos — Acém" },
  { teste: /\balcatra\b/, categoria: PROTEINA, subcategoria: "Bovinos — Alcatra" },
  { teste: /\bancho\b|entrecote/, categoria: PROTEINA, subcategoria: "Bovinos — Ancho" },
  { teste: /assado de tira/, categoria: PROTEINA, subcategoria: "Bovinos — Assado de tira" },
  { teste: /bife de chorizo/, categoria: PROTEINA, subcategoria: "Bovinos — Bife de chorizo" },
  { teste: /contra file|contrafile/, categoria: PROTEINA, subcategoria: "Bovinos — Contra-filé" },
  { teste: /costela bovina|costela de boi/, categoria: PROTEINA, subcategoria: "Bovinos — Costela" },
  { teste: /\bcostela\b/, categoria: PROTEINA, subcategoria: "Tipo de proteína/corte a definir" },
  { teste: /coxao duro/, categoria: PROTEINA, subcategoria: "Bovinos — Coxão duro" },
  { teste: /coxao mole/, categoria: PROTEINA, subcategoria: "Bovinos — Coxão mole" },
  { teste: /\bcupim\b/, categoria: PROTEINA, subcategoria: "Bovinos — Cupim" },
  { teste: /file mignon bovino|\bfile mignon\b/, categoria: PROTEINA, subcategoria: "Bovinos — Filé mignon" },
  { teste: /\bfraldinha\b/, categoria: PROTEINA, subcategoria: "Bovinos — Fraldinha" },
  { teste: /\blagarto\b/, categoria: PROTEINA, subcategoria: "Bovinos — Lagarto" },
  { teste: /\bmaminha\b/, categoria: PROTEINA, subcategoria: "Bovinos — Maminha" },
  { teste: /\bmusculo\b/, categoria: PROTEINA, subcategoria: "Bovinos — Músculo" },
  { teste: /paleta bovina/, categoria: PROTEINA, subcategoria: "Bovinos — Paleta" },
  { teste: /\bpatinho\b/, categoria: PROTEINA, subcategoria: "Bovinos — Patinho" },
  { teste: /peito bovino|peito de boi/, categoria: PROTEINA, subcategoria: "Bovinos — Peito" },
  { teste: /\bpicanha\b/, categoria: PROTEINA, subcategoria: "Bovinos — Picanha" },
  { teste: /ponta de agulha/, categoria: PROTEINA, subcategoria: "Bovinos — Ponta de agulha" },
  { teste: /\brabada\b/, categoria: PROTEINA, subcategoria: "Bovinos — Rabada" },
  { teste: /carne bovina moida|carne moida bovina/, categoria: PROTEINA, subcategoria: "Bovinos — Carne moída (corte a definir)" },
  { teste: /\bcarne bovina\b|\bbovino\b|\bbovina\b|\bboi\b/, categoria: PROTEINA, subcategoria: "Bovinos — corte a definir" },

  { teste: /frango inteiro|galinha inteira/, categoria: PROTEINA, subcategoria: "Aves — Frango inteiro" },
  { teste: /sobrecoxa/, categoria: PROTEINA, subcategoria: "Aves — Sobrecoxa" },
  { teste: /peito de frango|\bpeito de ave\b/, categoria: PROTEINA, subcategoria: "Aves — Peito" },
  { teste: /\bcoxa\b/, categoria: PROTEINA, subcategoria: "Aves — Coxa" },
  { teste: /\basas? de frango\b/, categoria: PROTEINA, subcategoria: "Aves — Asa" },
  { teste: /\bmoela\b/, categoria: PROTEINA, subcategoria: "Aves — Moela" },
  { teste: /figado de frango/, categoria: PROTEINA, subcategoria: "Aves — Fígado" },
  { teste: /\bperu\b/, categoria: PROTEINA, subcategoria: "Aves — Peru" },
  { teste: /\bchester\b/, categoria: PROTEINA, subcategoria: "Aves — Chester" },
  { teste: /\bfrango\b|\bgalinha\b|\bgaleto\b/, categoria: PROTEINA, subcategoria: "Aves — tipo/corte a definir" },

  { teste: /\bcamarao\b/, categoria: PROTEINA, subcategoria: "Frutos do mar — Camarão" },
  { teste: /\blula\b/, categoria: PROTEINA, subcategoria: "Frutos do mar — Lula" },
  { teste: /\bmexilhao\b/, categoria: PROTEINA, subcategoria: "Frutos do mar — Mexilhão" },
  { teste: /\bpolvo\b/, categoria: PROTEINA, subcategoria: "Frutos do mar — Polvo" },
  { teste: /marisco|lagosta|caranguejo|\bsiri\b/, categoria: PROTEINA, subcategoria: "Frutos do mar — Mariscos" },
  { teste: /tilapia/, categoria: PROTEINA, subcategoria: "Pescados — Tilápia" },
  { teste: /merluza/, categoria: PROTEINA, subcategoria: "Pescados — Merluza" },
  { teste: /salmao/, categoria: PROTEINA, subcategoria: "Pescados — Salmão" },
  { teste: /bacalhau/, categoria: PROTEINA, subcategoria: "Pescados — Bacalhau" },
  { teste: /dourado/, categoria: PROTEINA, subcategoria: "Pescados — Dourado" },
  { teste: /robalo/, categoria: PROTEINA, subcategoria: "Pescados — Robalo" },
  { teste: /namorado/, categoria: PROTEINA, subcategoria: "Pescados — Namorado" },
  { teste: /sardinha/, categoria: PROTEINA, subcategoria: "Pescados — Sardinha" },
  { teste: /\bcarpa\b/, categoria: PROTEINA, subcategoria: "Pescados — Carpa" },
  { teste: /\batu[mn]\b/, categoria: PROTEINA, subcategoria: "Pescados — Atum" },
  { teste: /\bpeixe\b|pescado/, categoria: PROTEINA, subcategoria: "Pescados — espécie a definir" },
  { teste: /\bcarne\b|\bproteina\b/, categoria: PROTEINA, subcategoria: "Tipo de proteína/corte a definir" },

  { teste: /bacon|toucinho/, categoria: FRIOS, subcategoria: "Bacon e toucinho" },
  { teste: /presunto|prosciutto|parma|coppa|copa curada/, categoria: FRIOS, subcategoria: "Presuntos e carnes curadas" },
  { teste: /salame/, categoria: FRIOS, subcategoria: "Salames" },
  { teste: /linguica|salsicha|mortadela|embutido|frios|curado/, categoria: FRIOS, subcategoria: "Linguiças e embutidos" },

  { teste: /mussarela|mucarela|queijo|parmesao|coalho|provolone|gorgonzola|colonial|requeijao|ricota|catupiry|burrata/, categoria: LATICINIOS, subcategoria: "Queijos" },
  { teste: /creme de leite|creme azedo|\bleite\b|manteiga/, categoria: LATICINIOS, subcategoria: "Leite e derivados" },
  { teste: /\bovos?\b/, categoria: LATICINIOS, subcategoria: "Ovos" },

  { teste: /molho|ketchup|mostarda|shoyu|barbecue|extrato de tomate|tomate seco|sweet chilli|molho ingles|vinagre|demi glace|pesto/, categoria: MOLHOS, subcategoria: "Molhos e bases culinárias" },
  { teste: /azeitona|alcaparra|conserva|picles/, categoria: MOLHOS, subcategoria: "Condimentos e conservas" },

  { teste: /abacate|abacaxi|banana|limao|\bfrutas?\b|laranja|\bmaca\b|manga|morango|\buva\b|figo|maracuja|\bcoco\b|goiaba|\bpera\b|mamao|melao|melancia|kiwi|ameixa|pessego/, categoria: FRUTAS, subcategoria: "Frutas frescas" },
  { teste: /cogumelo|champignon|shitake|shimeji/, categoria: VERDURAS, subcategoria: "Cogumelos" },
  { teste: /couve|rucula|alface|agriao|espinafre|acelga|repolho|folhas/, categoria: VERDURAS, subcategoria: "Folhas" },
  { teste: /manjericao|alecrim|cebolinha|cheiro verde|salsinha|salsa|coentro|manjerona|\balho\b|alho picado|gengibre|hortela|ervas/, categoria: VERDURAS, subcategoria: "Ervas e aromáticos" },
  { teste: /batata|mandioca|macaxeira|aipim|mandioquinha|inhame|tuberculo|raiz/, categoria: VERDURAS, subcategoria: "Raízes e tubérculos" },
  { teste: /cebola|cenoura|\btomate\b|pimentao|moranga|abobora|\bmilho\b|legume|chuchu|abobrinha|berinjela|beringela|beterraba|quiabo|jilo|palmito|vagem|brocolis/, categoria: VERDURAS, subcategoria: "Legumes e hortaliças" },

  { teste: /feijao carioca/, categoria: LEGUMINOSAS, subcategoria: "Feijão carioca" },
  { teste: /feijao preto/, categoria: LEGUMINOSAS, subcategoria: "Feijão preto" },
  { teste: /feijao|lentilha|grao de bico|ervilha|leguminosa/, categoria: LEGUMINOSAS, subcategoria: "Outras leguminosas" },
  { teste: /aveia/, categoria: CEREAIS, subcategoria: "Aveia" },
  { teste: /quinoa/, categoria: CEREAIS, subcategoria: "Quinoa" },
  { teste: /\barroz\b/, categoria: CEREAIS, subcategoria: "Arroz" },
  { teste: /\bmilho\b/, categoria: CEREAIS, subcategoria: "Milho" },
  { teste: /trigo|cevada|cereal|graos?/, categoria: CEREAIS, subcategoria: "Cevada e outros cereais" },

  { teste: /massa|macarrao|spaghetti|fettuccine|rigatoni|lasanha|capeletti|rondeli|tortilha|nhoque|penne|ravioli|canelone|talharim|tortei/, categoria: MASSAS, subcategoria: "Massas" },
  { teste: /farinha|fermento|polvilho|amido|maisena|fuba|pao\b/, categoria: MASSAS, subcategoria: "Farinhas e amidos" },
  { teste: /azeite/, categoria: OLEOS, subcategoria: "Azeites" },
  { teste: /\boleo\b|oleo vegetal|gordura|banha/, categoria: OLEOS, subcategoria: "Óleos vegetais" },

  { teste: /bolo|torta|pudim|mousse|cheesecake|sorvete|gelato|sobremesa|panetone|brigadeiro|doce de leite|goiabada/, categoria: SOBREMESAS, subcategoria: "Doces e sobremesas" },
  { teste: /acucar|\bmel\b|melado|geleia|chocolate|cacau/, categoria: SOBREMESAS, subcategoria: "Doces e sobremesas" },
  { teste: /\bsal\b|sal grosso|pimenta|paprica|canela|cominho|oregano|louro|tempero|curry|acafrao|noz moscada|colorau/, categoria: MOLHOS, subcategoria: "Temperos secos" },

  { teste: /agua/, categoria: BEBIDAS, subcategoria: "Água" },
  { teste: /cerveja|vinho|refrigerante|coca|suco|cachaca|conhaque|aguardente|licor/, categoria: BEBIDAS, subcategoria: "Outras bebidas" },
  { teste: /erva mate|cha\b|cafe\b|infusao/, categoria: BEBIDAS, subcategoria: "Cafés, chás e infusões" },
];

const CATEGORIA_VALIDAS = new Map(CATEGORIAS_INSUMO.map((categoria) => [normalizarNome(categoria.nome), categoria]));
const MAPA_SUBCATEGORIA_LEGADA: Record<string, { categoria: string; subcategoria: string }> = {
  "carnes bovinas": { categoria: PROTEINA, subcategoria: "Bovinos — corte a definir" },
  "carnes suinas": { categoria: PROTEINA, subcategoria: "Suínos — corte a definir" },
  "aves": { categoria: PROTEINA, subcategoria: "Aves — tipo/corte a definir" },
  "pescados": { categoria: PROTEINA, subcategoria: "Pescados — espécie a definir" },
  "frutos do mar": { categoria: PROTEINA, subcategoria: "Frutos do mar — tipo a definir" },
  "cereais e leguminosas": { categoria: CEREAIS, subcategoria: "Outros grãos" },
  "massas e tortilhas": { categoria: MASSAS, subcategoria: "Massas" },
  "legumes raizes e tuberculos": { categoria: VERDURAS, subcategoria: "Legumes e hortaliças" },
  "folhas ervas e temperos frescos": { categoria: VERDURAS, subcategoria: "Folhas" },
  "frutas": { categoria: FRUTAS, subcategoria: "Frutas frescas" },
};

export function classificarPorNome(nome: string): { categoria: string; subcategoria: string } | null {
  const alvo = normalizarNome(nome);
  if (!alvo) return null;
  for (const regra of REGRAS) {
    if (regra.teste.test(alvo)) return { categoria: regra.categoria, subcategoria: regra.subcategoria };
  }
  return null;
}

/** O cadastro explícito só prevalece quando usa a taxonomia alimentar atual. */
export function classificarInsumo(
  nome: string,
  categoriaCadastro?: string | null,
  subcategoriaCadastro?: string | null,
): Classificacao | null {
  const porNome = classificarPorNome(nome);
  const categoriaRaw = categoriaCadastro?.trim() ?? "";
  const subcategoriaRaw = subcategoriaCadastro?.trim() ?? "";
  const categoriaNormalizada = normalizarNome(categoriaRaw);

  if (categoriaRaw && !/^importado_/.test(categoriaNormalizada)) {
    const atual = CATEGORIA_VALIDAS.get(categoriaNormalizada);
    if (atual) {
      const sub = atual.subcategorias.find((item) => normalizarNome(item) === normalizarNome(subcategoriaRaw));
      if (sub) return { categoria: atual.nome, subcategoria: sub, origem: "cadastro" };
      if (porNome?.categoria === atual.nome) {
        return { ...porNome, origem: "nome" };
      }
      if (!subcategoriaRaw) return { categoria: atual.nome, subcategoria: null, origem: "cadastro" };
    }
  }

  const subcategoriaLegada = MAPA_SUBCATEGORIA_LEGADA[normalizarNome(subcategoriaRaw)];
  if (subcategoriaLegada) {
    return { ...subcategoriaLegada, origem: "nome" };
  }

  return porNome ? { ...porNome, origem: "nome" } : null;
}

export function listarCategorias(): CategoriaInsumo[] {
  return CATEGORIAS_INSUMO;
}
