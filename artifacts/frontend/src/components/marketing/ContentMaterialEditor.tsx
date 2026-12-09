import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import {
  MATERIAL_TEXT_FIELDS,
  buildMaterialDraft,
  buildMaterialTextPatch,
  hasMaterialHashtags,
  materialImagesOf,
  materialObjectPath,
  normalizeMaterialMediaUrl,
  type MaterialTextDraft,
  type MaterialTextField,
} from "@/lib/marketing/material-edit";
import { Image as ImageIcon, Library, Loader2, Save, Sparkles, Upload, X } from "lucide-react";

/** Mídia da Biblioteca usada como opção de troca de imagem da peça. */
export interface MaterialAssetOption {
  id: string;
  type: string;
  source?: string;
  storageUrl: string;
  accessUrl?: string | null;
  originalFilename?: string | null;
}

const TEXT_FIELDS = MATERIAL_TEXT_FIELDS;

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_IMAGES = 10;

function authHeaders(): Record<string, string> {
  const token = localStorage.getItem("vendorai_token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function jsonHeaders(): Record<string, string> {
  return { ...authHeaders(), "Content-Type": "application/json" };
}

const normalizeMediaUrl = normalizeMaterialMediaUrl;

/**
 * Edição manual do material de uma peça já gerada.
 *
 * O revisor precisa corrigir o que a IA escreveu e trocar a foto antes de
 * aprovar — até aqui a fila só mostrava a prévia, obrigando a refazer a peça
 * inteira (e gastar geração) para mudar uma palavra ou uma imagem. Aqui o texto
 * é salvo na própria variação e a imagem pode ser enviada, escolhida na
 * Biblioteca ou gerada de novo. Nada disso cria versão nova.
 */
export default function ContentMaterialEditor({
  tenantId,
  contentGenerationId,
  calendarItemId,
  hotelPhotosOnly = false,
  variationIndex,
  contentType,
  variation,
  assets,
  onClose,
  onTextSaved,
  onImageChanged,
}: {
  tenantId: string;
  contentGenerationId: string;
  calendarItemId?: string;
  hotelPhotosOnly?: boolean;
  variationIndex: number;
  contentType: string;
  variation: Record<string, unknown> | null;
  assets: MaterialAssetOption[];
  onClose: () => void;
  onTextSaved: (info: { approvalReset: number }) => void | Promise<void>;
  onImageChanged: () => void | Promise<void>;
}) {
  const { toast } = useToast();
  const [draft, setDraft] = useState<MaterialTextDraft>(() => buildMaterialDraft(variation));
  const [savingText, setSavingText] = useState(false);
  const [busyImage, setBusyImage] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  const [aiInstruction, setAiInstruction] = useState("");
  const [textInstruction, setTextInstruction] = useState("");
  const [textField, setTextField] = useState<MaterialTextField | "">("");
  const [suggesting, setSuggesting] = useState(false);
  const [suggestion, setSuggestion] = useState<{ field: MaterialTextField; text: string; original: string } | null>(null);
  const [selectedImages, setSelectedImages] = useState<string[]>([]);
  const [appendFromLibrary, setAppendFromLibrary] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const appendUploadRef = useRef(false);

  const images = materialImagesOf(variation);
  const isVideo = ["reels", "tiktok", "youtube_short", "youtube_video"].includes(contentType);
  const supportsCarousel = contentType === "feed" || contentType === "carrossel";
  const hasTextFields = Object.keys(draft.fields).length > 0;
  const hasHashtags = hasMaterialHashtags(variation);

  const original = useMemo(() => buildMaterialDraft(variation), [variation]);

  const changedText = useMemo(
    () => buildMaterialTextPatch(draft, original, { hasHashtags }),
    [draft, original, hasHashtags],
  );

  const dirty = Object.keys(changedText).length > 0;
  const libraryAssets = useMemo(
    () => assets.filter((asset) => asset.type === "image" && (!hotelPhotosOnly || ["upload", "imported"].includes(asset.source ?? ""))),
    [assets, hotelPhotosOnly],
  );

  async function suggestText() {
    if (!calendarItemId || !textField || !textInstruction.trim() || suggesting) return;
    const original = draft.fields[textField] ?? "";
    setSuggesting(true);
    setSuggestion(null);
    try {
      const response = await fetch(
        `/api/tenants/${tenantId}/content-calendar/${calendarItemId}/material-suggestion`,
        {
          method: "POST",
          headers: jsonHeaders(),
          body: JSON.stringify({ field: textField, instruction: textInstruction.trim(), currentText: original }),
        },
      );
      const body = await response.json() as { text?: string; error?: string };
      if (!response.ok || !body.text) throw new Error(body.error ?? "Não foi possível sugerir uma alteração.");
      setSuggestion({ field: textField, text: body.text, original });
    } catch (error) {
      toast({ title: "Sugestão indisponível", description: error instanceof Error ? error.message : "Tente novamente.", variant: "destructive" });
    } finally {
      setSuggesting(false);
    }
  }

  async function saveText() {
    if (!dirty || savingText) return;
    if (typeof changedText["caption"] === "string" && changedText["caption"].trim().length === 0) {
      const confirmed = window.confirm("A legenda ficará vazia. Salvar esta peça sem texto principal?");
      if (!confirmed) return;
    }
    setSavingText(true);
    try {
      const response = await fetch(
        `/api/tenants/${tenantId}/content/${contentGenerationId}/variations/${variationIndex}/text`,
        { method: "PATCH", headers: jsonHeaders(), body: JSON.stringify(changedText) },
      );
      const body = await response.json().catch(() => ({})) as { error?: string; approvalReset?: number };
      if (!response.ok) throw new Error(body.error ?? "Não foi possível salvar o texto da peça.");
      const approvalReset = Number(body.approvalReset ?? 0);
      toast({
        title: "Texto salvo",
        description: approvalReset > 0
          ? "A peça voltou para revisão porque o material aprovado mudou."
          : "A peça já mostra a versão editada.",
      });
      await onTextSaved({ approvalReset });
    } catch (error) {
      toast({
        title: "Não foi possível salvar o texto",
        description: error instanceof Error ? error.message : "Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setSavingText(false);
    }
  }

  async function patchImage(objectPath: string, append: boolean) {
    const response = await fetch(
      `/api/tenants/${tenantId}/content/${contentGenerationId}/variations/${variationIndex}/image`,
      {
        method: "PATCH",
        headers: jsonHeaders(),
        body: JSON.stringify({ objectPath, field: "imageUrl", append }),
      },
    );
    const body = await response.json().catch(() => ({})) as { error?: string };
    if (!response.ok) throw new Error(body.error ?? "Não foi possível salvar a imagem da peça.");
  }

  async function requestUploadUrl(file: File) {
    try {
      const res = await fetch("/api/storage/uploads/request-url", {
        method: "POST",
        headers: jsonHeaders(),
        body: JSON.stringify({ name: file.name, size: file.size, contentType: file.type }),
      });
      if (!res.ok) throw new Error("Não foi possível preparar o upload da imagem.");
      return await res.json() as { uploadURL: string; objectPath: string };
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Falha ao preparar o upload.");
      throw error;
    }
  }

  async function putFile(uploadURL: string, file: File) {
    try {
      const res = await fetch(uploadURL, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
      if (!res.ok) throw new Error("Falha ao enviar a imagem para o storage.");
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Falha ao enviar a imagem.");
      throw error;
    }
  }

  async function runImageAction(action: string, work: () => Promise<void>, successDescription: string) {
    if (busyImage) return;
    setBusyImage(action);
    setActionError("");
    try {
      await work();
      toast({ title: "Imagem atualizada", description: successDescription });
      await onImageChanged();
    } catch (error) {
      toast({
        title: "Não foi possível atualizar a imagem",
        description: error instanceof Error ? error.message : "Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setBusyImage(null);
    }
  }

  async function uploadFile(file: File, append: boolean) {
    if (!file.type.startsWith("image/")) throw new Error("Escolha um arquivo de imagem (JPG, PNG ou WebP).");
    if (file.size > MAX_IMAGE_BYTES) throw new Error("Máximo de 10 MB por imagem.");
    if (append && images.length >= MAX_IMAGES) throw new Error(`O limite é de ${MAX_IMAGES} imagens por peça.`);

    const { uploadURL, objectPath } = await requestUploadUrl(file);
    await putFile(uploadURL, file);
    await patchImage(objectPath, append);
  }

  function handleFiles(files: File[]) {
    const file = files[0];
    if (!file) return;
    const append = appendUploadRef.current;
    appendUploadRef.current = false;
    void runImageAction(
      append ? "add-page" : "upload",
      () => uploadFile(file, append),
      append ? "A imagem entrou como nova página da peça." : "Sua imagem substituiu a anterior nesta peça.",
    );
  }

  function generateImage() {
    const endpoint = images.length > 0 ? "regenerate-image" : "generate-image";
    void runImageAction(
      "ai",
      async () => {
        const response = await fetch(
          `/api/tenants/${tenantId}/content/${contentGenerationId}/variations/${variationIndex}/${endpoint}`,
          {
            method: "POST",
            headers: jsonHeaders(),
            body: JSON.stringify({
            imageCount: 1,
            observations: aiInstruction.trim() || undefined,
          }),
          },
        );
        const body = await response.json().catch(() => ({})) as { error?: string };
        if (!response.ok) throw new Error(body.error ?? "A geração da imagem falhou.");
      },
      "A IA criou uma nova imagem para esta peça.",
    );
  }

  function chooseFromLibrary(asset: MaterialAssetOption) {
    void runImageAction(
      `library:${asset.id}`,
      () => patchImage(materialObjectPath(asset.storageUrl), appendFromLibrary),
      appendFromLibrary ? "A foto foi adicionada à peça." : "A foto da Biblioteca substituiu a imagem principal.",
    );
    setLibraryOpen(false);
  }

  function removeImages(urls: string[]) {
    if (urls.length === 0) return;
    void runImageAction(
      "remove-selected",
      async () => {
        const response = await fetch(
          `/api/tenants/${tenantId}/content/${contentGenerationId}/variations/${variationIndex}/image`,
          { method: "DELETE", headers: jsonHeaders(), body: JSON.stringify({ imageUrls: urls }) },
        );
        const body = await response.json().catch(() => ({})) as { error?: string };
        if (!response.ok) throw new Error(body.error ?? "Não foi possível remover as imagens.");
        setSelectedImages([]);
      },
      "As imagens selecionadas foram removidas da peça.",
    );
  }

  return (
    <div className="mt-3 rounded-lg border border-primary/25 bg-muted/20 p-4" data-vendorai-material-editor>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold">Editar material</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Ajuste o texto e a imagem desta peça. Salvar corrige a versão atual — não cria outra peça nem consome geração.
          </p>
        </div>
        <Button type="button" size="icon" variant="ghost" className="h-8 w-8" onClick={onClose} aria-label="Fechar edição do material">
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="space-y-3">
          {!hasTextFields && !hasHashtags && (
            <p className="rounded-md border border-dashed bg-background px-3 py-2 text-xs text-muted-foreground">
              Esta peça não tem texto estruturado editável. A imagem abaixo ainda pode ser trocada.
            </p>
          )}

          {calendarItemId && hasTextFields && (
            <details className="rounded-md border bg-background p-3">
              <summary className="cursor-pointer text-sm font-medium">Editar texto com a Vendi</summary>
              <div className="mt-3 space-y-2">
                <label className="block text-xs font-medium">
                  Campo a alterar
                  <select className="mt-1 block w-full rounded-md border bg-background p-2 text-sm" value={textField} onChange={(event) => setTextField(event.target.value as MaterialTextField | "")}>
                    <option value="">Selecione o campo</option>
                    {TEXT_FIELDS.filter(({ key }) => key in draft.fields).map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </label>
                <label className="block text-xs font-medium">
                  O que você quer mudar?
                  <textarea className="mt-1 block w-full rounded-md border bg-background p-2 text-sm" value={textInstruction} maxLength={1000} onChange={(event) => setTextInstruction(event.target.value)} placeholder="Ex.: Encurte a legenda e mantenha o convite para cotação." />
                </label>
                <Button size="sm" variant="outline" disabled={suggesting || !textField || !textInstruction.trim()} onClick={() => void suggestText()}>
                  {suggesting ? "Preparando sugestão…" : "Ver sugestão"}
                </Button>
                {suggestion && (
                  <div className="space-y-2 rounded-md border p-3 text-sm">
                    <p className="font-medium">Sugestão da Vendi</p>
                    <p className="whitespace-pre-wrap">{suggestion.text}</p>
                    <Button size="sm" disabled={draft.fields[suggestion.field] !== suggestion.original} onClick={() => {
                      setDraft((current) => ({ ...current, fields: { ...current.fields, [suggestion.field]: suggestion.text } }));
                      setSuggestion(null);
                    }}>Usar no rascunho</Button>
                    {draft.fields[suggestion.field] !== suggestion.original && (
                      <p className="text-xs text-muted-foreground">O campo mudou enquanto a sugestão era preparada. Peça uma nova sugestão.</p>
                    )}
                  </div>
                )}
              </div>
            </details>
          )}

          {TEXT_FIELDS.filter((field) => field.key in draft.fields).map((field) => (
            <label key={field.key} className="block">
              <span className="text-xs font-medium">{field.label}</span>
              {field.multiline ? (
                <textarea
                  className="mt-1 min-h-24 w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/30"
                  value={draft.fields[field.key] ?? ""}
                  onChange={(event) => setDraft((current) => ({
                    ...current,
                    fields: { ...current.fields, [field.key]: event.target.value },
                  }))}
                />
              ) : (
                <input
                  className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-primary/30"
                  value={draft.fields[field.key] ?? ""}
                  onChange={(event) => setDraft((current) => ({
                    ...current,
                    fields: { ...current.fields, [field.key]: event.target.value },
                  }))}
                />
              )}
              <span className="mt-1 block text-[11px] text-muted-foreground">{field.help}</span>
            </label>
          ))}

          {hasHashtags && (
            <label className="block">
              <span className="text-xs font-medium">Hashtags</span>
              <input
                className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-primary/30"
                value={draft.hashtags}
                onChange={(event) => setDraft((current) => ({ ...current, hashtags: event.target.value }))}
                placeholder="#hashtag1 #hashtag2"
              />
              <span className="mt-1 block text-[11px] text-muted-foreground">Separe por espaço. Até 40 hashtags.</span>
            </label>
          )}

          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] text-muted-foreground">
              {dirty ? "Há alterações de texto não salvas." : "Sem alterações de texto."}
            </span>
            <Button type="button" size="sm" disabled={!dirty || savingText} onClick={() => void saveText()}>
              {savingText ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Save className="h-3.5 w-3.5 mr-1" />}
              Salvar texto
            </Button>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold flex items-center gap-1.5"><ImageIcon className="h-3.5 w-3.5 text-primary" />Imagem da peça</p>

          {images.length > 0 ? (
            <div className="grid grid-cols-2 gap-2">
              {images.map((url, imageIndex) => (
                <div key={url} className="relative">
                  <img src={normalizeMediaUrl(url)} alt={`Imagem ${imageIndex + 1} da peça`} className="h-24 w-full rounded-md border object-cover" />
                  <button
                    type="button"
                    className="absolute right-1 top-1 rounded-full bg-background/90 p-1 text-muted-foreground shadow hover:text-destructive"
                    onClick={() => removeImages([url])}
                    disabled={Boolean(busyImage)}
                    aria-label={`Remover imagem ${imageIndex + 1}`}
                  >
                    {busyImage === "remove-selected" ? <Loader2 className="h-3 w-3 animate-spin" /> : <X className="h-3 w-3" />}
                  </button>
                  <input type="checkbox" className="absolute bottom-2 left-2 h-4 w-4"
                    aria-label={`Selecionar imagem ${imageIndex + 1}`}
                    disabled={Boolean(busyImage)}
                    checked={selectedImages.includes(url)}
                    onChange={(event) => setSelectedImages((current) => event.target.checked
                      ? [...current, url]
                      : current.filter((selected) => selected !== url))}
                  />
                  {imageIndex === 0 && supportsCarousel && images.length > 1 && (
                    <span className="absolute left-1 top-1 rounded bg-background/90 px-1 text-[9px] font-medium">capa</span>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-md border border-dashed p-4 text-center text-xs text-muted-foreground">
              {isVideo ? "Esta peça usa vídeo; troque a mídia no produtor de vídeo." : "Sem imagem nesta peça."}
            </div>
          )}

          {images.some((url) => selectedImages.includes(url)) && (
            <Button type="button" size="sm" variant="destructive" disabled={Boolean(busyImage)}
              onClick={() => removeImages(images.filter((url) => selectedImages.includes(url)))}>
              Remover selecionadas ({images.filter((url) => selectedImages.includes(url)).length})
            </Button>
          )}

          {actionError && (
            <p className="rounded-md border border-destructive/30 bg-destructive/10 px-2 py-1.5 text-[11px] text-destructive" role="alert">
              {actionError}
            </p>
          )}

          {!isVideo && (
            <div className="grid gap-1.5">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(event) => {
                  handleFiles(Array.from(event.target.files ?? []));
                  event.target.value = "";
                }}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="justify-start"
                disabled={Boolean(busyImage)}
                onClick={() => { appendUploadRef.current = false; fileInputRef.current?.click(); }}
              >
                {busyImage === "upload" ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Upload className="h-3.5 w-3.5 mr-1.5" />}
                {images.length > 0 ? "Trocar imagem" : "Enviar imagem"}
              </Button>

              {supportsCarousel && images.length > 0 && images.length < MAX_IMAGES && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="justify-start"
                  disabled={Boolean(busyImage)}
                  onClick={() => { appendUploadRef.current = true; fileInputRef.current?.click(); }}
                >
                  {busyImage === "add-page" ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Upload className="h-3.5 w-3.5 mr-1.5" />}
                  Adicionar página
                </Button>
              )}

              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="justify-start"
                disabled={Boolean(busyImage)}
                onClick={() => { setAppendFromLibrary(false); setLibraryOpen((current) => !current); }}
              >
                <Library className="h-3.5 w-3.5 mr-1.5" />
                Escolher da Biblioteca
              </Button>

              {supportsCarousel && images.length > 0 && images.length < MAX_IMAGES && (
                <Button type="button" size="sm" variant="ghost" className="justify-start" disabled={Boolean(busyImage)}
                  onClick={() => { setAppendFromLibrary(true); setLibraryOpen(true); }}>
                  Adicionar foto da Biblioteca
                </Button>
              )}
              {libraryOpen && (
                <div className="rounded-md border bg-background p-2">
                  {libraryAssets.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground">
                      Nenhuma imagem na Biblioteca. Envie uma acima ou organize suas mídias em Central de Mídias.
                    </p>
                  ) : (
                    <div className="grid grid-cols-3 gap-1.5">
                      {libraryAssets.map((asset) => (
                        <button
                          key={asset.id}
                          type="button"
                          className="relative overflow-hidden rounded border hover:ring-2 hover:ring-primary/40"
                          disabled={Boolean(busyImage)}
                          onClick={() => chooseFromLibrary(asset)}
                          title={asset.originalFilename ?? "Usar esta imagem"}
                        >
                          <img
                            src={asset.accessUrl ?? normalizeMediaUrl(asset.storageUrl)}
                            alt={asset.originalFilename ?? "Imagem da biblioteca"}
                            className="h-16 w-full object-cover"
                          />
                          {busyImage === `library:${asset.id}` && (
                            <span className="absolute inset-0 grid place-items-center bg-background/70">
                              <Loader2 className="h-4 w-4 animate-spin" />
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {hotelPhotosOnly ? (
                <p className="text-xs text-muted-foreground">Esta peça usa fotos reais da Biblioteca de mídias.</p>
              ) : (
                <>
              <label className="block">
                <span className="text-[11px] text-muted-foreground">Orientação para a IA (opcional)</span>
                <input
                  className="mt-1 h-8 w-full rounded-md border bg-background px-2 text-xs outline-none focus:ring-2 focus:ring-primary/30"
                  value={aiInstruction}
                  maxLength={600}
                  onChange={(event) => setAiInstruction(event.target.value)}
                  placeholder="Ex.: troque o texto da imagem por “Pacotes 2027”"
                />
              </label>

              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="justify-start"
                disabled={Boolean(busyImage)}
                onClick={generateImage}
              >
                {busyImage === "ai" ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 mr-1.5" />}
                {images.length > 0 ? "Gerar outra com IA" : "Gerar imagem com IA"}
              </Button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 flex-wrap border-t pt-2">
        <span className="text-[11px] text-muted-foreground">
          A alteração entra na versão atual e mantém o vínculo com o calendário.
        </span>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>Fechar edição</Button>
      </div>
    </div>
  );
}
