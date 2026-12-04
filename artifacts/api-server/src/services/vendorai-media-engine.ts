import { randomUUID } from "crypto";
import { pool } from "@workspace/db";
import { createMediaJob } from "./media-jobs.js";
import { createProcessingMediaProject } from "./media-library.js";
import { startVendorAiPhotoVideo } from "./vendorai-photo-video.js";
import { startVendorAiMediaBatch, type MediaBatchItem } from "./vendorai-media-batch.js";
import { startVendorAiAiImageTool } from "./vendorai-ai-image-tools.js";
import { generateVendorAiMusic } from "./vendorai-music-engine.js";
import { generateVendorAiLipSync } from "./vendorai-lipsync-engine.js";
import { prepareGuidedVideoAudio } from "./guided-video-audio-director.js";
import { mediaProviderAvailable } from "./media-provider-router.js";
import { withTenantClient } from "../lib/tenant-context";

export type VendorAiMediaCapability =
  | "video_edit"
  | "video_clips"
  | "video_caption"
  | "video_batch"
  | "video_compose"
  | "voice_profile"
  | "voice_synthesize"
  | "persona_profile"
  | "avatar_lipsync"
  | "music_generate"
  | "video_generate"
  | "image_resize"
  | "image_crop"
  | "image_optimize"
  | "image_enhance"
  | "image_convert"
  | "image_remove_background"
  | "image_variations"
  | "image_replace_background"
  | "image_remove_object"
  | "image_outpaint"
  | "photo_video"
  | "media_batch";

export interface VendorAiMediaEngineCapabilities {
  provider: "vendorai";
  externalAvatarProviderRequired: false;
  capabilities: Record<VendorAiMediaCapability, "ready" | "building">;
}

export type VendorAiWorkerKind = "voice" | "lipsync" | "music";
export type VendorAiWorkerStatus = { configured: boolean; ready: boolean; checkedAt: string };

export const vendorAiWorkerStatus: Record<VendorAiWorkerKind, VendorAiWorkerStatus> = {
  voice: { configured: Boolean(process.env["VENDORAI_MEDIA_WORKER_URL"]), ready: false, checkedAt: new Date(0).toISOString() },
  lipsync: { configured: Boolean(process.env["VENDORAI_LIPSYNC_WORKER_URL"]), ready: false, checkedAt: new Date(0).toISOString() },
  music: { configured: Boolean(process.env["VENDORAI_MUSIC_WORKER_URL"]), ready: false, checkedAt: new Date(0).toISOString() },
};

async function workerHealthReady(url: string | undefined, kind: VendorAiWorkerKind): Promise<boolean> {
  if (!url) return false;
  try {
    const response = await fetch(`${url.replace(/\/$/, "")}/health`, { signal: AbortSignal.timeout(2500) });
    if (!response.ok) return false;
    const health = await response.json() as Record<string, unknown>;
    if (kind === "lipsync" || kind === "music") return health["ready"] === true;
    return health["status"] === "ok" && (health["cudaAvailable"] === true || health["device"] === "cpu");
  } catch { return false; }
}

export const vendorAiMediaEngineCapabilities: VendorAiMediaEngineCapabilities = {
  provider: "vendorai",
  externalAvatarProviderRequired: false,
  capabilities: {
    video_edit: "ready", video_clips: "ready", video_caption: "ready", video_batch: "building", video_compose: "ready",
    voice_profile: "ready", voice_synthesize: "building", persona_profile: "ready", avatar_lipsync: "building", music_generate: "building",
    video_generate: "ready", image_resize: "ready", image_crop: "ready", image_optimize: "ready", image_enhance: "ready", image_convert: "ready",
    image_remove_background: "ready", image_variations: "ready", image_replace_background: "ready", image_remove_object: "ready", image_outpaint: "ready",
    photo_video: "ready", media_batch: "ready",
  },
};

export async function refreshVendorAiWorkerCapabilities(): Promise<void> {
  const checkedAt = new Date().toISOString();
  const urls: Record<VendorAiWorkerKind, string | undefined> = {
    voice: process.env["VENDORAI_MEDIA_WORKER_URL"],
    lipsync: process.env["VENDORAI_LIPSYNC_WORKER_URL"],
    music: process.env["VENDORAI_MUSIC_WORKER_URL"],
  };
  const [voiceReady, lipSyncReady, musicReady] = await Promise.all([
    workerHealthReady(urls.voice, "voice"), workerHealthReady(urls.lipsync, "lipsync"), workerHealthReady(urls.music, "music"),
  ]);
  vendorAiWorkerStatus.voice = { configured: Boolean(urls.voice), ready: voiceReady, checkedAt };
  vendorAiWorkerStatus.lipsync = { configured: Boolean(urls.lipsync), ready: lipSyncReady, checkedAt };
  vendorAiWorkerStatus.music = { configured: Boolean(urls.music), ready: musicReady, checkedAt };
  vendorAiMediaEngineCapabilities.capabilities.voice_synthesize = voiceReady ? "ready" : "building";
  vendorAiMediaEngineCapabilities.capabilities.avatar_lipsync = lipSyncReady ? "ready" : "building";
  vendorAiMediaEngineCapabilities.capabilities.video_batch = voiceReady && lipSyncReady ? "ready" : "building";
  // Música real também está disponível via Replicate (sem worker próprio).
  const replicateMusicReady = mediaProviderAvailable("replicate", "music_standard");
  vendorAiMediaEngineCapabilities.capabilities.music_generate = musicReady || replicateMusicReady ? "ready" : "building";
}

void refreshVendorAiWorkerCapabilities();
const workerHealthTimer = setInterval(() => { void refreshVendorAiWorkerCapabilities(); }, 30_000);
workerHealthTimer.unref?.();

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.map(String).map((item) => item.trim()).filter(Boolean) : [];
}
function mediaBatchItems(value: unknown): MediaBatchItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item)).map((item) => ({
    assetId: String(item["assetId"] ?? ""),
    operation: String(item["operation"] ?? "") as MediaBatchItem["operation"],
    options: item["options"] && typeof item["options"] === "object" && !Array.isArray(item["options"]) ? item["options"] as MediaBatchItem["options"] : undefined,
  }));
}
function optionalString(value: unknown): string | null { return typeof value === "string" && value.trim() ? value.trim() : null; }
function record(value: unknown): Record<string, unknown> { return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function normalize(value: unknown): string { return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); }
function tokens(value: unknown): string[] {
  const stop = new Set(["para", "como", "com", "uma", "das", "dos", "por", "que", "seu", "sua", "de", "do", "da", "em", "no", "na", "mais", "video", "cena", "campanha"]);
  return Array.from(new Set(normalize(value).replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((word) => word.length >= 4 && !stop.has(word))));
}

type ProfessionalLibraryAsset = {
  id: string;
  type: "image" | "video";
  role: string;
  source: string;
  originalFilename: string;
  metadata: Record<string, unknown>;
  createdAt: string | Date | null;
};

async function realMediaPlanInputs(tenantId: string, context: Record<string, unknown>): Promise<Array<Record<string, unknown>>> {
  const requested = Array.isArray(context["mediaInputs"])
    ? (context["mediaInputs"] as unknown[]).map(record).filter((item) => Boolean(String(item["assetId"] ?? "").trim()))
    : [];
  const requestedIds = new Set(requested.map((item) => String(item["assetId"] ?? "").trim()));
  const result = await pool.query(
    `SELECT id, type, role, source, original_filename, metadata, created_at
       FROM media_assets
      WHERE tenant_id = $1
        AND type IN ('image', 'video')
        AND source <> 'generated'
      ORDER BY created_at DESC
      LIMIT 250`,
    [tenantId],
  );
  const assets: ProfessionalLibraryAsset[] = result.rows.map((row) => ({
    id: String(row.id),
    type: row.type === "video" ? "video" : "image",
    role: String(row.role ?? "source"),
    source: String(row.source ?? "upload"),
    originalFilename: String(row.original_filename ?? ""),
    metadata: record(row.metadata),
    createdAt: row.created_at ?? null,
  }));
  if (!assets.length) return [];

  const search = tokens([
    context["prompt"], context["campaignName"], context["channel"], context["contentType"],
  ].filter(Boolean).join(" "));
  const ranked = assets.map((asset, index) => {
    let metadataText = "";
    try { metadataText = JSON.stringify(asset.metadata); } catch {}
    const haystack = normalize(`${asset.originalFilename} ${asset.role} ${metadataText}`);
    const overlap = search.reduce((score, token) => score + (haystack.includes(token) ? 4 : 0), 0);
    const requestedBonus = requestedIds.has(asset.id) ? 100 : 0;
    const ownedBonus = asset.source === "upload" || asset.source === "imported" ? 15 : 0;
    const brollBonus = asset.role === "broll" ? 8 : 0;
    return { asset, index, score: overlap + requestedBonus + ownedBonus + brollBonus };
  }).sort((a, b) => b.score !== a.score ? b.score - a.score : a.index - b.index);

  const selectedAssets = ranked
    .slice(0, Math.min(8, Math.max(3, requestedIds.size || 6)))
    .map((item) => item.asset);
  const selectedCount = selectedAssets.length;
  return selectedAssets.map((asset, index) => ({
    assetId: asset.id,
    type: asset.type,
    role: index === 0 ? "opening" : index === selectedCount - 1 ? "closing" : asset.role === "product" ? "product" : "broll",
    importance: "preferred",
    order: index,
    note: `Mídia real da Biblioteca: ${asset.originalFilename || asset.id}`,
  }));
}

async function prepareProfessionalMediaPlanVideo(input: {
  tenantId: string;
  operation: VendorAiMediaCapability;
  context: Record<string, unknown>;
}): Promise<Record<string, unknown>> {
  if (input.operation !== "video_generate") return input.context;
  const source = String(input.context["source"] ?? "").trim().toLowerCase();
  if (source !== "media-plan") return input.context;

  const mediaInputs = await realMediaPlanInputs(input.tenantId, input.context);
  if (!mediaInputs.length) {
    throw new Error("VIDEO_PROFESSIONAL_MEDIA_REQUIRED: o roteiro está pronto, mas o tenant ainda não possui fotos/vídeos reais suficientes na Biblioteca. Adicione mídias ou produza com um Dublê validado no Vídeo Studio Profissional.");
  }
  const currentEffects = record(input.context["effects"]);
  return {
    ...input.context,
    generationMode: "media_only",
    mediaInputs,
    professionalProduction: true,
    professionalPolicy: "real_media_first",
    effects: {
      ...currentEffects,
      preset: "clean",
      intensity: "soft",
      transition: "smooth",
      motion: "drift",
      color: "natural",
      grain: false,
      vignette: false,
      sharpen: true,
      sfx: "none",
    },
  };
}

async function assertVideoGenerationWithinTenantLimits(input: {
  tenantId: string;
  context: Record<string, unknown>;
}): Promise<void> {
  const limitResult = await withTenantClient(input.tenantId, (client) => client.query(
    `SELECT monthly_video_jobs_limit,
            monthly_premium_video_jobs_limit,
            max_concurrent_video_jobs,
            max_duration_seconds,
            enabled
       FROM tenant_video_generation_limits
      WHERE tenant_id = $1
      LIMIT 1`,
    [input.tenantId],
  )).catch(() => ({ rows: [] as any[] }));

  const row = limitResult.rows[0] as Record<string, unknown> | undefined;
  const enabled = row ? row["enabled"] !== false : true;
  if (!enabled) return;

  const monthlyLimit = Math.max(0, Number(row?.["monthly_video_jobs_limit"] ?? 10));
  const premiumMonthlyLimit = Math.max(0, Number(row?.["monthly_premium_video_jobs_limit"] ?? 0));
  const concurrentLimit = Math.max(1, Number(row?.["max_concurrent_video_jobs"] ?? 1));
  const maxDuration = Math.max(4, Number(row?.["max_duration_seconds"] ?? 30));

  const requestedDuration = Math.max(4, Math.round(Number(input.context["duration"] ?? 15)));
  if (requestedDuration > maxDuration) {
    throw new Error(`VIDEO_TENANT_DURATION_LIMIT: duração máxima permitida para este tenant é ${maxDuration}s`);
  }

  const engine = normalize(input.context["engine"]);
  const qualityMode = normalize(input.context["qualityMode"]);
  const premiumRequested = qualityMode === "cinema"
    || engine === "veo-3.1"
    || engine === "google/veo-3.1"
    || engine.includes("gen4.5");

  const usage = await pool.query(
    `SELECT
        COUNT(*) FILTER (
          WHERE status IN ('running','done')
            AND created_at >= date_trunc('month', NOW())
        )::int AS month_jobs,
        COUNT(*) FILTER (
          WHERE status = 'running'
        )::int AS running_jobs,
        COUNT(*) FILTER (
          WHERE status IN ('running','done')
            AND created_at >= date_trunc('month', NOW())
            AND (
              lower(COALESCE(input->>'qualityMode','')) = 'cinema'
              OR lower(COALESCE(input->>'engine','')) IN ('veo-3.1', 'google/veo-3.1')
              OR lower(COALESCE(input->>'engine','')) LIKE '%gen4.5%'
            )
        )::int AS month_premium_jobs
       FROM media_jobs
      WHERE tenant_id = $1
        AND operation = 'video_generate'`,
    [input.tenantId],
  );

  const counters = usage.rows[0] as Record<string, unknown> | undefined;
  const monthJobs = Number(counters?.["month_jobs"] ?? 0);
  const runningJobs = Number(counters?.["running_jobs"] ?? 0);
  const monthPremiumJobs = Number(counters?.["month_premium_jobs"] ?? 0);

  if (runningJobs >= concurrentLimit) {
    throw new Error(`VIDEO_TENANT_CONCURRENT_LIMIT: este tenant já possui ${runningJobs} geração(ões) de vídeo em andamento`);
  }
  if (monthJobs >= monthlyLimit) {
    throw new Error(`VIDEO_TENANT_MONTHLY_LIMIT: cota mensal de ${monthlyLimit} vídeo(s) atingida para este tenant`);
  }
  if (premiumRequested && monthPremiumJobs >= premiumMonthlyLimit) {
    throw new Error(`VIDEO_TENANT_PREMIUM_LIMIT: cota mensal de ${premiumMonthlyLimit} vídeo(s) Cinema atingida para este tenant`);
  }
}

function aiVideoProviderReady() {
  return mediaProviderAvailable("google-vertex", "video_standard")
    || mediaProviderAvailable("replicate", "video_standard");
}

function imageAssetIdsFromContext(context: Record<string, unknown>): string[] {
  const ids: string[] = [];
  const inputs = Array.isArray(context["mediaInputs"]) ? context["mediaInputs"] : [];
  for (const entry of inputs) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const row = entry as Record<string, unknown>;
    const type = String(row["type"] ?? "image");
    if (type !== "image") continue;
    const id = String(row["assetId"] ?? "").trim();
    if (id) ids.push(id);
  }
  if (Array.isArray(context["assetIds"])) {
    for (const value of context["assetIds"]) {
      const id = String(value ?? "").trim();
      if (id) ids.push(id);
    }
  }
  return [...new Set(ids)];
}

export async function createVendorAiMediaGenerationJob(input: {
  tenantId: string; userId?: string | null; title: string; operation: VendorAiMediaCapability; context?: Record<string, unknown>;
}) {
  const suppliedContext = input.context ?? {};

  // Sem provedor de vídeo (Vertex/Veo ou Replicate), monta o vídeo com as fotos
  // reais do tenant em vez de falhar. Mantém o fluxo do Plano de Mídia andando
  // sem custo de geração de vídeo por IA.
  if (input.operation === "video_generate" && !aiVideoProviderReady()) {
    const assetIds = imageAssetIdsFromContext(suppliedContext);
    if (assetIds.length >= 2) {
      const landscape = String(suppliedContext["aspectRatio"] ?? "").toLowerCase() === "landscape";
      return startVendorAiPhotoVideo({
        tenantId: input.tenantId,
        userId: input.userId ?? null,
        title: input.title,
        assetIds: assetIds.slice(0, 8),
        secondsPerImage: 4,
        format: landscape ? "16:9" : "9:16",
        fit: "cover",
      });
    }
    throw new Error(
      "Vídeo indisponível: nenhum provedor de IA de vídeo está configurado e há menos de 2 fotos na Biblioteca para montar o Reel. Envie fotos do negócio ou configure REPLICATE_API_TOKEN/Vertex.",
    );
  }
  const initialContext = input.operation === "video_generate"
    ? {
        ...suppliedContext,
        engine: suppliedContext["engine"] ?? "google/veo-3.1-lite",
        qualityMode: suppliedContext["qualityMode"] ?? "standard",
        resolution: suppliedContext["resolution"] ?? "720p",
      }
    : suppliedContext;
  if (input.operation === "video_generate") {
    await assertVideoGenerationWithinTenantLimits({ tenantId: input.tenantId, context: initialContext });
  }
  const professionalContext = await prepareProfessionalMediaPlanVideo({ tenantId: input.tenantId, operation: input.operation, context: initialContext });
  const context = input.operation === "video_generate"
    ? await prepareGuidedVideoAudio({ tenantId: input.tenantId, userId: input.userId ?? null, title: input.title, context: professionalContext })
    : professionalContext;

  if (input.operation === "photo_video") {
    const rawFormat = String(context["format"] ?? "16:9");
    const format = rawFormat === "9:16" || rawFormat === "1:1" ? rawFormat : "16:9";
    return startVendorAiPhotoVideo({ tenantId: input.tenantId, userId: input.userId ?? null, title: input.title, assetIds: stringArray(context["assetIds"]), secondsPerImage: Number(context["secondsPerImage"] ?? 3), format });
  }
  if (input.operation === "media_batch") {
    return startVendorAiMediaBatch({ tenantId: input.tenantId, userId: input.userId ?? null, title: input.title, items: mediaBatchItems(context["items"]) });
  }
  if (["image_remove_background", "image_variations", "image_replace_background", "image_remove_object", "image_outpaint"].includes(input.operation)) {
    const rawSize = String(context["size"] ?? "1024x1024");
    const size = rawSize === "1024x1536" || rawSize === "1536x1024" ? rawSize : "1024x1024";
    return startVendorAiAiImageTool({
      tenantId: input.tenantId,
      userId: input.userId ?? null,
      title: input.title,
      assetId: String(context["assetId"] ?? ""),
      operation: input.operation as "image_remove_background" | "image_variations" | "image_replace_background" | "image_remove_object" | "image_outpaint",
      prompt: typeof context["prompt"] === "string" ? context["prompt"] : undefined,
      count: Number(context["count"] ?? 2),
      size,
    });
  }
  if (input.operation === "music_generate") {
    return generateVendorAiMusic({ tenantId: input.tenantId, userId: input.userId ?? null, title: input.title, prompt: String(context["prompt"] ?? ""), durationSeconds: Number(context["durationSeconds"] ?? 30), style: optionalString(context["style"]), mood: optionalString(context["mood"]), energy: optionalString(context["energy"]), instrumental: context["instrumental"] !== false });
  }
  if (input.operation === "avatar_lipsync") {
    return generateVendorAiLipSync({ tenantId: input.tenantId, userId: input.userId ?? null, title: input.title, identityId: String(context["identityId"] ?? ""), audioAssetId: String(context["audioAssetId"] ?? ""), bboxShift: Number(context["bboxShift"] ?? 0) });
  }

  const projectId = await createProcessingMediaProject({ tenantId: input.tenantId, userId: input.userId ?? null, title: input.title, operation: input.operation, context: { ...context, engine: "vendorai", externalAvatarProvider: false } });
  const jobId = randomUUID();
  await createMediaJob({ id: jobId, tenantId: input.tenantId, projectId, operation: input.operation, provider: "vendorai", input: { ...context, userId: input.userId ?? null, title: input.title }, snapshot: { status: "running", progress: 0 } });
  return { projectId, jobId };
}
