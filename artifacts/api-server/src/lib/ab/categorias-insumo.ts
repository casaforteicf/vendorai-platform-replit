/**
 * Classificação dos insumos do restaurante.
 *
 * A taxonomia separa o grupo operacional de compra da subcategoria alimentar.
 * Um item do cardápio pode não estar vinculado ao catálogo; nesse caso, o nome
 * sugere a categoria. A classificação salva no cadastro do insumo sempre vence.
 *
 * As categorias são compartilhadas pelo planejamento, compras e estoque. A
 * classificação é uma sugestão determinística e revisável: nomes genéricos ou
 * ingredientes não reconhecidos permanecem pendentes em vez de receberem uma
 * categoria inventada.
 */

export type CategoriaInsumo = {
  nome: string;
  subcategorias: string[];
};

export const CATEGORIAS_INSUMO: CategoriaInsumo[] = [
  {
    nome: "Carnes, aves e pescados",
    subcategorias: [
      "Carnes bovinas",
      "Carnes suínas",
      "Aves",
      "Pescados",
      "Frutos do mar",
    ],
  },
  {
    nome: "Frios e embutidos",
    subcategorias: [
      "Bacon e toucinho",
      "Presuntos e carnes curadas",
      "Salames",
      "Linguiças e embutidos",
      "Outros frios",
    ],
  },
  {
    nome: "Laticínios e ovos",
    subcategorias: ["Queijos", "Leite e derivados", "Ovos"],
  },
  {
    nome: "Hortifruti",
    subcategorias: [
      "Legumes e hortaliças",
      "Raízes e tubérculos",
      "Folhas",
      "Ervas frescas e aromáticos",
      "Frutas",
      "Cogumelos",
    ],
  },
  {
    nome: "Mercearia",
    subcategorias: [
      "Cereais e grãos",
      "Leguminosas",
      "Massas, tortilhas e massas recheadas",
      "Farinhas, amidos e fermentos",
      "Óleos e azeites",
      "Açúcares, mel e doces",
      "Sal e temperos secos",
      "Molhos e bases culinárias",
      "Condimentos e conservas",
      "Caldos e fundos",
    ],
  },
  {
    nome: "Confeitaria e sobremesas",
    subcategorias: ["Bolos e tortas", "Doces e sobremesas", "Pães e confeitaria"],
  },
  {
    nome: "Bebidas",
    subcategorias: [
      "Água",
      "Bebidas alcoólicas",
      "Cafés, chás e infusões",
      "Outras bebidas",
    ],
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

/** Minúsculas, sem acento e sem espaços duplicados. */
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

const CARNES = "Carnes, aves e pescados";
const FRIOS = "Frios e embutidos";
const LATICINIOS = "Laticínios e ovos";
const HORTIFRUTI = "Hortifruti";
const MERCEARIA = "Mercearia";
const BEBIDAS = "Bebidas";
const CONFEITARIA = "Confeitaria e sobremesas";
const PRODUCAO = "Produção interna";

/**
 * Regras ordenadas da mais específica para a mais genérica. A ordem evita,
 * por exemplo, classificar caldo de galinha como ave ou alho picado como item
 * desconhecido. Termos genéricos recebem uma classe ampla que o gestor pode
 * ajustar no cadastro do insumo.
 */
const REGRAS: Regra[] = [
  { teste: /^arroz cozido$/, categoria: PRODUCAO, subcategoria: "Preparações prontas" },
  { teste: /caldo|fundo culinario/, categoria: MERCEARIA, subcategoria: "Caldos e fundos" },

  { teste: /costelinha|\bpernil\b|\bpanceta\b|lombo suino|barriga de porco|copa lombo/, categoria: CARNES, subcategoria: "Carnes suínas" },
  { teste: /costela bovina|costela de boi|\bcostela\b/, categoria: CARNES, subcategoria: "Carnes bovinas" },
  { teste: /camarao|mexilhao|\blula\b|\bpolvo\b|lagosta|caranguejo|siri|frutos do mar/, categoria: CARNES, subcategoria: "Frutos do mar" },
  { teste: /peixe|tilapia|merluza|salmao|sardinha|dourado|robalo|namorado|bacalhau|atum|pescados?/, categoria: CARNES, subcategoria: "Pescados" },
  { teste: /frango|galinha|galeto|aves?|sobrecoxa|\bcoxa\b|peito de frango|chester|peru/, categoria: CARNES, subcategoria: "Aves" },
  { teste: /file mignon|\bfile\b|alcatra|picanha|maminha|lagarto|acem|patinho|carne moida|carnes? bovinas?|carnes? suinas?|\bcarne\b|ancho|cupim|figado|mondongo/, categoria: CARNES, subcategoria: "Carnes bovinas" },

  { teste: /bacon|toucinho/, categoria: FRIOS, subcategoria: "Bacon e toucinho" },
  { teste: /presunto|prosciutto|parma|coppa|copa curada/, categoria: FRIOS, subcategoria: "Presuntos e carnes curadas" },
  { teste: /salame/, categoria: FRIOS, subcategoria: "Salames" },
  { teste: /linguica|salsicha|mortadela|embutido|frios|curado/, categoria: FRIOS, subcategoria: "Linguiças e embutidos" },

  { teste: /mussarela|mucarela|queijo|parmesao|coalho|provolone|gorgonzola|colonial|requeijao|ricota|catupiry/, categoria: LATICINIOS, subcategoria: "Queijos" },
  { teste: /creme de leite|creme azedo|\bleite\b|manteiga/, categoria: LATICINIOS, subcategoria: "Leite e derivados" },
  { teste: /\bovos?\b/, categoria: LATICINIOS, subcategoria: "Ovos" },

  { teste: /molho|ketchup|mostarda|shoyu|barbecue|extrato de tomate|tomate seco|sweet chilli|molho ingles|vinagre|demi glace|pesto/, categoria: MERCEARIA, subcategoria: "Molhos e bases culinárias" },
  { teste: /azeitona|alcaparra|conserva|picles/, categoria: MERCEARIA, subcategoria: "Condimentos e conservas" },

  { teste: /abacate|abacaxi|banana|limao|\bfrutas?\b|laranja|\bmaca\b|manga|morango|\buva\b|figo|maracuja|\bcoco\b|goiaba|\bpera\b|mamao|melao|melancia|kiwi|ameixa|pessego/, categoria: HORTIFRUTI, subcategoria: "Frutas" },
  { teste: /cogumelo|champignon|shitake|shimeji/, categoria: HORTIFRUTI, subcategoria: "Cogumelos" },
  { teste: /couve|rucula|alface|agriao|espinafre|acelga|repolho|folhas/, categoria: HORTIFRUTI, subcategoria: "Folhas" },
  { teste: /manjericao|alecrim|cebolinha|cheiro verde|salsinha|salsa|coentro|manjerona|\balho\b|alho picado|gengibre|hortela|ervas/, categoria: HORTIFRUTI, subcategoria: "Ervas frescas e aromáticos" },
  { teste: /batata|mandioca|macaxeira|aipim|mandioquinha|inhame|tuberculo|raiz/, categoria: HORTIFRUTI, subcategoria: "Raízes e tubérculos" },
  { teste: /cebola|cenoura|\btomate\b|pimentao|moranga|abobora|\bmilho\b|legume|chuchu|abobrinha|berinjela|beringela|beterraba|quiabo|jilo|palmito|vagem/, categoria: HORTIFRUTI, subcategoria: "Legumes e hortaliças" },

  { teste: /feijao|lentilha|grao de bico|ervilha|leguminosa/, categoria: MERCEARIA, subcategoria: "Leguminosas" },
  { teste: /arroz|aveia|cereal|graos?/, categoria: MERCEARIA, subcategoria: "Cereais e grãos" },
  { teste: /massa|macarrao|spaghetti|fettuccine|rigatoni|lasanha|capeletti|rondeli|tortilha|nhoque|penne|ravioli|canelone|talharim|tortei/, categoria: MERCEARIA, subcategoria: "Massas, tortilhas e massas recheadas" },
  { teste: /farinha|fermento|polvilho|amido|maisena|fuba/, categoria: MERCEARIA, subcategoria: "Farinhas, amidos e fermentos" },
  { teste: /azeite|\boleo\b|oleo vegetal|gordura/, categoria: MERCEARIA, subcategoria: "Óleos e azeites" },
  { teste: /bolo|torta|pudim|mousse|cheesecake|sorvete|gelato|sobremesa|panetone|brigadeiro|doce de leite|goiabada/, categoria: CONFEITARIA, subcategoria: "Doces e sobremesas" },
  { teste: /acucar|\bmel\b|melado|geleia|chocolate|cacau/, categoria: MERCEARIA, subcategoria: "Açúcares, mel e doces" },
  { teste: /\bsal\b|sal grosso|pimenta|paprica|canela|cominho|oregano|louro|tempero|curry|acafrao|noz moscada|colorau/, categoria: MERCEARIA, subcategoria: "Sal e temperos secos" },

  { teste: /agua/, categoria: BEBIDAS, subcategoria: "Água" },
  { teste: /cerveja|vinho|refrigerante|coca|suco|cachaca|conhaque|aguardente|licor/, categoria: BEBIDAS, subcategoria: "Bebidas alcoólicas" },
  { teste: /erva mate|cha\b|cafe\b|infusao/, categoria: BEBIDAS, subcategoria: "Cafés, chás e infusões" },
];

export function classificarPorNome(nome: string): { categoria: string; subcategoria: string } | null {
  const alvo = normalizarNome(nome);
  if (!alvo) return null;
  for (const regra of REGRAS) {
    if (regra.teste.test(alvo)) return { categoria: regra.categoria, subcategoria: regra.subcategoria };
  }
  return null;
}

/**
 * Cadastro do catálogo é fonte principal; nome é fallback. Categoria sem
 * subcategoria continua visível para revisão manual.
 */
export function classificarInsumo(
  nome: string,
  categoriaCadastro?: string | null,
  subcategoriaCadastro?: string | null,
): Classificacao | null {
  if (categoriaCadastro && categoriaCadastro.trim()) {
    return {
      categoria: categoriaCadastro.trim(),
      subcategoria: subcategoriaCadastro?.trim() || null,
      origem: "cadastro",
    };
  }
  const porNome = classificarPorNome(nome);
  return porNome ? { ...porNome, origem: "nome" } : null;
}

export function listarCategorias(): CategoriaInsumo[] {
  return CATEGORIAS_INSUMO;
}
