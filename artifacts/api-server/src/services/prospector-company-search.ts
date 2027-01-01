export type ProspectorCompanySearchResult = {
  nomeEmpresa: string;
  endereco: string | null;
  telefone: string | null;
  whatsapp: string | null;
  rating: number | null;
  reviewCount: number | null;
  siteOficial: string | null;
};

function deriveWhatsapp(telefone: string | null): string | null {
  if (!telefone) return null;
  const digits = telefone.replace(/\D/g, "");
  const local = digits.length > 11 ? digits.slice(-11) : digits;
  return local.length === 11 && local[2] === "9" ? telefone : null;
}

export async function searchProspectorCompanies(input: {
  atividade: string;
  localidade: string;
  maxResults?: number;
  pageToken?: string;
}): Promise<{ query: string; nextPageToken?: string; results: ProspectorCompanySearchResult[] }> {
  const apiKey = process.env["GOOGLE_PLACES_API_KEY"]?.trim();
  if (!apiKey) throw new Error("GOOGLE_PLACES_API_KEY não configurada");

  const atividade = input.atividade.trim();
  const localidade = input.localidade.trim();
  if (atividade.length < 2 || localidade.length < 2) {
    throw new Error("atividade e localidade são obrigatórias");
  }

  const maxResults = Math.min(Math.max(Number(input.maxResults ?? 10), 1), 20);
  const query = `${atividade} em ${localidade}`;

  const response = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    signal: AbortSignal.timeout(15000),
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask":
        "nextPageToken,places.id,places.businessStatus,places.addressComponents,places.primaryTypeDisplayName,places.displayName,places.formattedAddress,places.rating,places.userRatingCount,places.nationalPhoneNumber,places.websiteUri",
    },
    body: JSON.stringify({
      textQuery: query,
      languageCode: "pt-BR",
      pageSize: maxResults,
      pageToken: input.pageToken,
    }),
  });

  if (!response.ok) {
    const body = await response.json().catch(()=>null) as {error?: {details?: {reason?:string}[]}} | null;
    const reason = Array.isArray(body?.error?.details) && body.error.details.find(d=>
      /^(BILLING_DISABLED|BILLING_NOT_ACTIVE|SERVICE_DISABLED|API_KEY_INVALID|API_KEY_(IP_ADDRESS|SERVICE|HTTP_REFERRER|ANDROID_APP|IOS_APP)_BLOCKED|QUOTA_EXCEEDED|RATE_LIMIT_EXCEEDED)$/.test(d?.reason ?? "")
    )?.reason;
    throw new Error(`Google Places API erro ${response.status}${reason ? " "+reason : ""}`);
  }

  const data = await response.json() as {
    nextPageToken?: string;
    places?: Array<{
      id?: string;
      businessStatus?: string;
      primaryTypeDisplayName?: {text?: string};
      addressComponents?: {types?: string[]; shortText?: string; longText?: string}[];
      displayName?: { text?: string };
      formattedAddress?: string;
      rating?: number;
      userRatingCount?: number;
      nationalPhoneNumber?: string;
      websiteUri?: string;
    }>;
  };

  const results = (data.places ?? [])
    .filter((place) => Boolean(place.displayName?.text))
    .map((place) => ({
      placeId: place.id,
      businessStatus: place.businessStatus,
      category: place.primaryTypeDisplayName?.text,
      city: place.addressComponents?.find(c=>c.types?.includes("administrative_area_level_2"))?.longText,
      state: place.addressComponents?.find(c=>c.types?.includes("administrative_area_level_1"))?.shortText,
      nomeEmpresa: place.displayName!.text!,
      endereco: place.formattedAddress ?? null,
      telefone: place.nationalPhoneNumber ?? null,
      whatsapp: deriveWhatsapp(place.nationalPhoneNumber ?? null),
      rating: typeof place.rating === "number" ? place.rating : null,
      reviewCount: typeof place.userRatingCount === "number" ? place.userRatingCount : null,
      siteOficial: place.websiteUri ?? null,
    }));

  return { query, results, nextPageToken: data.nextPageToken };
}
