/**
 * Categorias de insumos do restaurante.
 *
 * A planilha de compras do hotel precisa da mesma taxonomia do dia a dia:
 * categoria → subcategoria → item. O item da lista de compras nem sempre tem
 * insumo no catálogo (ficha antiga), então a classificação cai para o NOME
 * quando não há cadastro. O catálogo, quando preenchido, sempre vence.
 *
 * Função PURA: quem lê (API) decide persistir ou só exibir.
 */

export type CategoriaInsumo = {
  nome: string;
  subcategorias: string[];
};

export const CATEGORIAS_INSUMO: CategoriaInsumo[] = [
  {
    nome: "Carnes, aves e pescados",
    subcategorias: ["Carnes bovinas", "Carnes suínas", "Aves", "Pescados"],
  },
  {
    nome: "Frios e embutidos",
    subcategorias: ["Frios, curados e linguiças"],
  },
  {
    nome: "Laticínios e ovos",
    subcategorias: ["Queijos", "Leite e derivados", "Ovos"],
  },
  {
    nome: "Hortifruti",
    subcategorias: ["Legumes, raízes e tubérculos", "Folhas, ervas e temperos frescos", "Frutas"],
  },
  {
    nome: "Mercearia",
    subcategorias: [
      "Cereais e leguminosas",
      "Massas e tortilhas",
      "Farinhas e fermentos",
      "Óleos e azeites",
      "Açúcares e mel",
      "Sal e temperos secos",
      "Molhos, condimentos e conservas",
      "Caldos prontos",
    ],
  },
  {
    nome: "Bebidas",
    subcategorias: ["Água, bebidas alcoólicas e infusões"],
  },
  {
    nome: "Produção interna",
    subcategorias: ["Bases e pré-preparos"],
  },
];

export type Classificacao = {
  categoria: string;
  subcategoria: string | null;
  origem: "cadastro" | "nome";
};

/** Minúsculas, sem acento e sem espaço duplicado: "Pão de Queijo " = "pao de queijo". */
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

/**
 * Regras por palavra-chave, da mais específica para a mais genérica.
 * A ordem importa: "costelinha" antes de "costela"; "creme de leite" antes de
 * "leite"; "arroz cozido" antes de "arroz".
 */
const REGRAS: Regra[] = [
  // Caldo vem antes de carnes/legumes: "caldo de galinha" é Mercearia/Caldos,
  // não Aves; "caldo de legumes" não é Hortifruti.
  { teste: /caldo/, categoria: "Mercearia", subcategoria: "Caldos prontos" },
  { teste: /^arroz cozido$/, categoria: "Produção interna", subcategoria: "Bases e pré-preparos" },
  { teste: /costelinha|\bpernil\b|\bpanceta\b|lombo|barriga de porco|copa lombo/, categoria: "Carnes, aves e pescados", subcategoria: "Carnes suínas" },
  { teste: /costela/, categoria: "Carnes, aves e pescados", subcategoria: "Carnes bovinas" },
  { teste: /file mignon|\bfile\b|alcatra|picanha|maminha|lagarto|acem|patinho|carne moida|\bcarne\b|costela bovina|ancho|cupim|figado|mondongo|copa\b|toucinho/, categoria: "Carnes, aves e pescados", subcategoria: "Carnes bovinas" },
  { teste: /frango|galinha|galeto|sobrecoxa|\bcoxa\b|peito de frango|desfiado/, categoria: "Carnes, aves e pescados", subcategoria: "Aves" },
  { teste: /peixe|tilapia|merluza|salmao|sardinha|camar|dourado|robalo|namorado|bacalhau|atum|mexilhao|lula|polvo|\bra\b/, categoria: "Carnes, aves e pescados", subcategoria: "Pescados" },
  { teste: /bacon|presunto|salame|linguica|frios|curado/, categoria: "Frios e embutidos", subcategoria: "Frios, curados e linguiças" },
  { teste: /mussarela|mucarela|queijo|parmesao|coalho|provolone|gorgonzola|colonial|requeijao|ricota|catupiry/, categoria: "Laticínios e ovos", subcategoria: "Queijos" },
  { teste: /creme de leite|creme azedo|\bleite\b|manteiga/, categoria: "Laticínios e ovos", subcategoria: "Leite e derivados" },
  { teste: /\bovo/, categoria: "Laticínios e ovos", subcategoria: "Ovos" },
  { teste: /molho|ketchup|mostarda|shoyu|barbecue|extrato|azeitona|alcaparra|vinagre|condimento|conserva|maionese|tomate seco|demi glace|pesto/, categoria: "Mercearia", subcategoria: "Molhos, condimentos e conservas" },
  { teste: /batata|mandioca|macaxeira|aipim|mandioquinha|cebola|cenoura|\btomate|pimentao|moranga|abobora|milho|legume|raiz|tuberculo|chuchu|abobrinha|berinjela|beringela|beterraba|repolho|brocolis|acelga|quiabo|jilo|palmito|ervilha|cogumelo|inhame|vagem/, categoria: "Hortifruti", subcategoria: "Legumes, raízes e tubérculos" },
  { teste: /couve|rucula|alface|manjericao|alecrim|cebolinha|cheiro verde|salsinha|salsa|coentro|manjerona|\balho\b|alho picado|gengibre|hortela|agriao|espinafre|ervas/, categoria: "Hortifruti", subcategoria: "Folhas, ervas e temperos frescos" },
  { teste: /abacate|abacaxi|banana|limao|fruta|laranja|\bmaca|manga|morango|\buva\b|figo|maracuja|\bcoco\b|goiaba|\bpera\b|mamao|melao|melancia|kiwi|ameixa|pessego/, categoria: "Hortifruti", subcategoria: "Frutas" },
  { teste: /arroz|feijao|lentilha|grao de bico|aveia|cereal|leguminosa/, categoria: "Mercearia", subcategoria: "Cereais e leguminosas" },
  { teste: /massa|macarrao|spaghetti|fettuccine|rigatoni|lasanha|capeletti|rondeli|tortilha|nhoque|penne|ravioli|polenta|canelone|talharim|tortei/, categoria: "Mercearia", subcategoria: "Massas e tortilhas" },
  { teste: /farinha|fermento|polvilho|amido|maisena|fuba/, categoria: "Mercearia", subcategoria: "Farinhas e fermentos" },
  { teste: /azeite|\boleo\b|oleo vegetal|gordura/, categoria: "Mercearia", subcategoria: "Óleos e azeites" },
  { teste: /acucar|\bmel\b|melado|geleia|doce de leite|goiabada|chocolate|cacau/, categoria: "Mercearia", subcategoria: "Açúcares e mel" },
  { teste: /\bsal\b|sal grosso|pimenta|paprica|canela|cominho|oregano|louro|tempero|curry|acafrao|noz moscada|colorau/, categoria: "Mercearia", subcategoria: "Sal e temperos secos" },
  { teste: /agua|cerveja|vinho|refrigerante|coca|suco|erva mate|cha\b|cafe\b|energetico|cachaca|conhaque|aguardente|licor/, categoria: "Bebidas", subcategoria: "Água, bebidas alcoólicas e infusões" },
];

/** Classifica pelo nome. Devolve null quando nenhuma regra se aplica (não inventa). */
export function classificarPorNome(nome: string): { categoria: string; subcategoria: string } | null {
  const alvo = normalizarNome(nome);
  if (!alvo) return null;
  for (const regra of REGRAS) {
    if (regra.teste.test(alvo)) return { categoria: regra.categoria, subcategoria: regra.subcategoria };
  }
  return null;
}

/**
 * Classificação efetiva: o cadastro vence; sem cadastro, o nome decide.
 * `subcategoria` do cadastro pode vir nula — nesse caso o nome completa.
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

/** Lista de categorias para o seletor da tela (com subcategorias). */
export function listarCategorias(): CategoriaInsumo[] {
  return CATEGORIAS_INSUMO;
}
