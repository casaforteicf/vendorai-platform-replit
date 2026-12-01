import { randomUUID } from "crypto";
import { pool } from "@workspace/db";
import { ObjectStorageService } from "../lib/objectStorage.js";
import { createMediaJob, updateMediaJob } from "./media-jobs.js";
import {
  createProcessingMediaProject,
  registerGeneratedMediaOutput,
  setMediaProjectStatus,
} from "./media-library.js";
import { normalizeMediaAudioRights } from "./media-rights.js";

const objectStorage = new ObjectStorageService();

export class MusicEngineNotReadyError extends Error {}
export class MusicGenerationInputError extends Error {}

function clampDuration(value: number): number {
  if (!Number.isFinite(value)) return 30;
  return Math.max(5, Math.min(90, Math.round(value)));
}

function generatedMusicRights(userId?: string | null) {
  return normalizeMediaAudioRights({
    status: "cleared",
    origin: "generated",
    commercialUse: true,
    paidAds: true,
    territories: ["*"],
    expiresAt: null,
    attributionRequired: false,
    attributionText: null,
    licenseReference: "VendorAI generated music — ACE-Step Apache-2.0 engine",
    evidenceAssetId: null,
    updatedAt: new Date().toISOString(),
    updatedByUserId: userId ?? null,
  });
}


/**
 * Música real via Replicate (quando não há worker ACE-Step próprio).
 *
 * Mesmo contrato da rota do worker: cria projeto/job, gera, salva na Biblioteca
 * com direitos liberados e conclui o job. Custo por geração, só quando chamado.
 */
async function generateMusicWithReplicate(input: {
  tenantId: string;
  userId?: string | null;
  prompt: string;
  title: string;
  durationSeconds: number;
  instrumental: boolean;
  rights: ReturnType<typeof generatedMusicRights>;
}): Promise<{
  projectId: string;
  jobId: string;
  audioUrl: string;
  assetId: string;
  versionId: string;
  rights: ReturnType<typeof generatedMusicRights>;
}> {
  const token = process.env["REPLICATE_API_TOKEN"]?.trim();
  if (!token) throw new MusicEngineNotReadyError("Music worker do VendorAI ainda não está configurado");

  const model = process.env["VENDORAI_MUSIC_REPLICATE_MODEL"]?.trim() || "meta/musicgen";
  const duration = Math.min(30, Math.max(5, Math.round(input.durationSeconds)));
  const modelVersion = process.env["VENDORAI_MUSIC_REPLICATE_VERSION"]?.trim() || "";
  const projectId = await createProcessingMediaProject({
    tenantId: input.tenantId,
    userId: input.userId ?? null,
    title: input.title,
    kind: "audio",
    operation: "music_generate",
    context: { prompt: input.prompt, durationSeconds: duration, engine: "replicate", model },
  });
  const jobId = randomUUID();
  await createMediaJob({
    id: jobId,
    tenantId: input.tenantId,
    projectId,
    operation: "music_generate",
    provider: "replicate",
    input: { prompt: input.prompt, durationSeconds: duration, instrumental: input.instrumental, model },
    snapshot: { status: "running", progress: 5 },
  });

  try {
    const createResponse = await fetch(
      modelVersion
        ? "https://api.replicate.com/v1/predictions"
        : `https://api.replicate.com/v1/models/${model}/predictions`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          prefer: "wait=60",
        },
        body: JSON.stringify(
          modelVersion
            ? { version: modelVersion, input: { prompt: input.prompt, duration } }
            : { input: { prompt: input.prompt, duration } },
        ),
        signal: AbortSignal.timeout(120_000),
      },
    );
    if (!createResponse.ok) {
      const detail = (await createResponse.text()).slice(0, 400);
      throw new Error(`Replicate respondeu ${createResponse.status}: ${detail}`);
    }
    let prediction = await createResponse.json() as {
      id?: string; status?: string; output?: unknown; error?: string; urls?: { get?: string };
    };

    const pollUrl = prediction.urls?.get;
    for (let attempt = 0; attempt < 60 && prediction.status !== "succeeded" && prediction.status !== "failed"; attempt += 1) {
      if (!pollUrl) break;
      await new Promise((resolve) => setTimeout(resolve, 3000));
      const poll = await fetch(pollUrl, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
      if (!poll.ok) continue;
      prediction = await poll.json() as typeof prediction;
      await updateMediaJob(jobId, input.tenantId, { status: "running", progress: Math.min(85, 20 + attempt * 3) }).catch(() => undefined);
    }
    if (prediction.status !== "succeeded") {
      throw new Error(prediction.error || "A geração de música no Replicate não concluiu a tempo.");
    }

    const output = prediction.output;
    const audioUrlFromProvider = Array.isArray(output)
      ? output.find((item) => typeof item === "string")
      : typeof output === "string"
        ? output
        : null;
    if (!audioUrlFromProvider) throw new Error("O Replicate não retornou arquivo de áudio.");

    const download = await fetch(audioUrlFromProvider, { signal: AbortSignal.timeout(120_000) });
    if (!download.ok) throw new Error(`Falha ao baixar a música gerada (${download.status}).`);
    const buffer = Buffer.from(await download.arrayBuffer());
    if (!buffer.length) throw new Error("Áudio gerado veio vazio.");

    const storageUrl = await objectStorage.savePrivateBuffer(buffer, "audio/mpeg", `music-${jobId}.mp3`);
    const metadata = {
      prompt: input.prompt,
      durationSeconds: duration,
      instrumental: input.instrumental,
      engine: "replicate",
      model,
      rights: input.rights,
    };
    const registered = await registerGeneratedMediaOutput({
      tenantId: input.tenantId,
      projectId,
      userId: input.userId ?? null,
      storageUrl,
      mimeType: "audio/mpeg",
      type: "audio",
      originalFilename: `music-${jobId}.mp3`,
      operation: "music_generate",
      label: "Trilha gerada com IA",
      metadata,
    });
    await pool.query(
      `UPDATE media_assets SET role = 'music', metadata = $4::jsonb WHERE tenant_id = $1 AND project_id = $2 AND id = $3`,
      [input.tenantId, projectId, registered.assetId, JSON.stringify(metadata)],
    );
    await updateMediaJob(jobId, input.tenantId, {
      status: "done",
      progress: 100,
      audioUrl: storageUrl,
      assetId: registered.assetId,
      versionId: registered.versionId,
    });
    return { projectId, jobId, audioUrl: storageUrl, ...registered, rights: input.rights };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha na geração musical via Replicate";
    await updateMediaJob(jobId, input.tenantId, { status: "error", error: message }).catch(() => undefined);
    await setMediaProjectStatus(input.tenantId, projectId, "draft").catch(() => undefined);
    throw error;
  }
}

export async function generateVendorAiMusic(input: {
  tenantId: string;
  userId?: string | null;
  prompt: string;
  title?: string;
  durationSeconds?: number;
  style?: string | null;
  mood?: string | null;
  energy?: string | null;
  instrumental?: boolean;
}): Promise<{
  projectId: string;
  jobId: string;
  audioUrl: string;
  assetId: string;
  versionId: string;
  rights: ReturnType<typeof generatedMusicRights>;
}> {
  const workerUrl = process.env["VENDORAI_MUSIC_WORKER_URL"]?.replace(/\/$/, "");
  const prompt = input.prompt.trim();
  if (!prompt || prompt.length > 1500) {
    throw new MusicGenerationInputError("prompt é obrigatório e deve ter até 1500 caracteres");
  }

  // Sem worker próprio, usa Replicate (música real, custo por geração).
  if (!workerUrl) {
    return generateMusicWithReplicate({
      tenantId: input.tenantId,
      userId: input.userId ?? null,
      prompt,
      title: input.title?.trim() || "Trilha gerada com IA",
      durationSeconds: clampDuration(input.durationSeconds ?? 30),
      instrumental: input.instrumental !== false,
      rights: generatedMusicRights(input.userId),
    });
  }

  const durationSeconds = clampDuration(input.durationSeconds ?? 30);
  const instrumental = input.instrumental !== false;
  const rights = generatedMusicRights(input.userId);
  const projectId = await createProcessingMediaProject({
    tenantId: input.tenantId,
    userId: input.userId ?? null,
    title: input.title?.trim() || "Trilha gerada com IA",
    kind: "audio",
    operation: "music_generate",
    context: {
      prompt,
      durationSeconds,
      style: input.style ?? null,
      mood: input.mood ?? null,
      energy: input.energy ?? null,
      instrumental,
      engine: "vendorai",
      modelFamily: "ace-step",
    },
  });

  const jobId = randomUUID();
  await createMediaJob({
    id: jobId,
    tenantId: input.tenantId,
    projectId,
    operation: "music_generate",
    provider: "vendorai",
    input: {
      prompt,
      durationSeconds,
      style: input.style ?? null,
      mood: input.mood ?? null,
      energy: input.energy ?? null,
      instrumental,
    },
    snapshot: { status: "running", progress: 5 },
  });

  try {
    const headers: Record<string, string> = { "content-type": "application/json" };
    const workerSecret = process.env["VENDORAI_MUSIC_WORKER_SECRET"];
    if (workerSecret) headers["x-vendorai-worker-secret"] = workerSecret;

    await updateMediaJob(jobId, input.tenantId, { status: "running", progress: 20 });
    const response = await fetch(`${workerUrl}/v1/music/generate`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        jobId,
        prompt,
        durationSeconds,
        style: input.style ?? null,
        mood: input.mood ?? null,
        energy: input.energy ?? null,
        instrumental,
      }),
      signal: AbortSignal.timeout(300_000),
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 600);
      throw new Error(`Music worker respondeu ${response.status}: ${detail}`);
    }

    const audioBuffer = Buffer.from(await response.arrayBuffer());
    if (!audioBuffer.length) throw new Error("Music worker retornou áudio vazio");

    await updateMediaJob(jobId, input.tenantId, { status: "running", progress: 80 });
    const audioUrl = await objectStorage.savePrivateBuffer(audioBuffer, "audio/wav", `music-${jobId}.wav`);
    const metadata = {
      prompt,
      durationSeconds,
      style: input.style ?? null,
      mood: input.mood ?? null,
      energy: input.energy ?? null,
      instrumental,
      engine: "vendorai",
      modelFamily: "ace-step",
      rights,
    };
    const registered = await registerGeneratedMediaOutput({
      tenantId: input.tenantId,
      projectId,
      userId: input.userId ?? null,
      storageUrl: audioUrl,
      mimeType: "audio/wav",
      type: "audio",
      originalFilename: `music-${jobId}.wav`,
      operation: "music_generate",
      label: "Trilha gerada com IA",
      metadata,
    });

    await pool.query(
      `UPDATE media_assets
          SET role = 'music', metadata = $4::jsonb
        WHERE tenant_id = $1 AND project_id = $2 AND id = $3`,
      [input.tenantId, projectId, registered.assetId, JSON.stringify(metadata)],
    );
    await updateMediaJob(jobId, input.tenantId, {
      status: "done",
      progress: 100,
      audioUrl,
      assetId: registered.assetId,
      versionId: registered.versionId,
    });

    return { projectId, jobId, audioUrl, ...registered, rights };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha desconhecida na geração musical";
    await updateMediaJob(jobId, input.tenantId, { status: "error", error: message }).catch(() => undefined);
    await setMediaProjectStatus(input.tenantId, projectId, "draft").catch(() => undefined);
    throw error;
  }
}
