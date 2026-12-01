import type { SiteGeneratorConfig } from "@workspace/db";

/**
 * Vídeo interativo na página publicada.
 *
 * Anúncio pago não aceita interação dentro do vídeo (Meta/Google). A
 * interatividade real acontece na página: o vídeo roda com CTA que aparece no
 * segundo combinado, botão de WhatsApp e barra de progresso. Este módulo monta
 * o bloco e o injeta no site publicado do tenant — sem dependência externa,
 * sem framework e sem alterar o HTML que o usuário editou.
 */

export interface InteractiveVideoChapter {
  atSeconds: number;
  label: string;
}

export interface InteractiveVideoChoice {
  label: string;
  href: string;
}

export interface InteractiveVideoInput {
  videoSrc: string;
  poster?: string | null;
  ctaAtSeconds?: number;
  ctaLabel?: string;
  ctaHref?: string;
  whatsappHref?: string | null;
  businessName?: string | null;
  chapters?: InteractiveVideoChapter[];
  choices?: InteractiveVideoChoice[];
  captionsVtt?: string | null;
}

const DEFAULT_CTA_AT = 8;

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isAllowedVideoSrc(url: string): boolean {
  const value = String(url ?? "").trim();
  return value.startsWith("/objects/")
    || value.startsWith("/api/storage/")
    || /^https:\/\//i.test(value);
}

/** WebVTT timestamped a partir do texto do site (sem inventar fala). */
export function buildCaptionsVtt(input: { headline?: string | null; cta?: string | null }): string | null {
  const headline = String(input.headline ?? "").replace(/\s+/g, " ").trim().slice(0, 90);
  const cta = String(input.cta ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!headline && !cta) return null;
  const cues: string[] = ["WEBVTT", ""];
  if (headline) cues.push("00:00:00.500 --> 00:00:05.000", headline, "");
  if (cta) cues.push("00:00:09.000 --> 00:00:14.500", cta, "");
  return cues.join("\n");
}

/** Número de WhatsApp em formato wa.me (só dígitos, com DDI quando informado). */
export function whatsappHref(raw: string | null | undefined): string | null {
  const digits = String(raw ?? "").replace(/\D+/g, "");
  if (digits.length < 10) return null;
  const withCountry = digits.length <= 11 ? `55${digits}` : digits;
  return `https://wa.me/${withCountry}`;
}

/**
 * Extrai o vídeo interativo do config do site. Só devolve algo quando existe
 * vídeo real do tenant — nunca inventa mídia.
 */
export function resolveInteractiveVideoInput(
  config: SiteGeneratorConfig | null | undefined,
  override?: { ctaLabel?: string; ctaHref?: string; ctaAtSeconds?: number },
): InteractiveVideoInput | null {
  if (!config) return null;
  const videos = Array.isArray(config.videos) ? config.videos.filter((url) => typeof url === "string" && url.trim()) : [];
  const videoSrc = videos[0]?.trim();
  if (!videoSrc || !isAllowedVideoSrc(videoSrc)) return null;
  const ctaText = typeof config.cta === "string" && config.cta.trim() ? config.cta.trim().slice(0, 40) : "Solicitar orçamento";
  return {
    videoSrc,
    ctaAtSeconds: override?.ctaAtSeconds ?? DEFAULT_CTA_AT,
    ctaLabel: override?.ctaLabel ?? ctaText,
    ctaHref: override?.ctaHref ?? "#contato",
    whatsappHref: whatsappHref(config.whatsapp),
    businessName: typeof config.name === "string" ? config.name : null,
    // Capítulos: abertura, o que é, prova e próximo passo.
    chapters: [
      { atSeconds: 0, label: "Abertura" },
      { atSeconds: 4, label: "Como funciona" },
      { atSeconds: 9, label: "Próximo passo" },
    ],
    choices: [
      { label: ctaText, href: override?.ctaHref ?? "#contato" },
      ...(whatsappHref(config.whatsapp) ? [{ label: "Falar no WhatsApp", href: whatsappHref(config.whatsapp)! }] : []),
    ],
    captionsVtt: buildCaptionsVtt({
      headline: typeof config.headline === "string" ? config.headline : null,
      cta: ctaText,
    }),
  };
}

export function buildInteractiveVideoBlock(input: InteractiveVideoInput): string {
  const src = escapeHtml(input.videoSrc);
  const ctaAt = Math.max(1, Math.min(120, Math.round(input.ctaAtSeconds ?? DEFAULT_CTA_AT)));
  const label = escapeHtml(input.ctaLabel?.trim() || "Solicitar orçamento");
  const href = escapeHtml(input.ctaHref?.trim() || "#contato");
  const whatsapp = input.whatsappHref ? escapeHtml(input.whatsappHref) : "";
  const title = escapeHtml(input.businessName?.trim() || "Vídeo");

  const chapters = (input.chapters ?? [])
    .filter((chapter) => Number.isFinite(chapter.atSeconds) && chapter.label?.trim())
    .slice(0, 6);
  const chapterButtons = chapters.map((chapter) => {
    const at = Math.max(0, Math.min(600, Math.round(chapter.atSeconds)));
    return `<button type="button" class="vai-iv-chapter" data-vai-chapter="${at}" style="border:1px solid rgba(255,255,255,.35);background:transparent;color:#e2e8f0;font-size:12px;padding:6px 10px;border-radius:999px;cursor:pointer">${escapeHtml(chapter.label.slice(0, 32))}</button>`;
  }).join("");

  const choices = (input.choices ?? [])
    .filter((choice) => choice.href?.trim() && choice.label?.trim())
    .slice(0, 3);
  const choiceLinks = choices.map((choice) =>
    `<a href="${escapeHtml(choice.href)}" class="vai-iv-cta-alt" style="background:rgba(255,255,255,.14);color:#fff;font-weight:600;font-size:13px;padding:9px 14px;border-radius:10px;text-decoration:none">${escapeHtml(choice.label.slice(0, 40))}</a>`,
  ).join("");

  const captionsVtt = typeof input.captionsVtt === "string" && input.captionsVtt.trim().startsWith("WEBVTT")
    ? input.captionsVtt
    : null;
  const captionsTrack = captionsVtt
    ? `<track kind="captions" srclang="pt-BR" label="Português" default src="data:text/vtt;charset=utf-8,${encodeURIComponent(captionsVtt)}">`
    : "";

  return `
<section data-vai-interactive-video data-cta-at="${ctaAt}" aria-label="${title}" style="padding:48px 20px;background:#0f172a">
  <div style="max-width:960px;margin:0 auto">
    <div class="vai-iv" style="position:relative;border-radius:18px;overflow:hidden;background:#000;box-shadow:0 24px 70px rgba(0,0,0,.35)">
      <video class="vai-iv-video" src="${src}" ${input.poster ? `poster="${escapeHtml(input.poster)}"` : ""} controls playsinline preload="metadata" style="display:block;width:100%;height:auto;max-height:70vh;background:#000">${captionsTrack}</video>
      <div class="vai-iv-cta" style="position:absolute;left:16px;right:16px;bottom:16px;display:none;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;padding:12px 14px;border-radius:14px;background:rgba(15,23,42,.88);backdrop-filter:blur(8px);color:#fff;font-family:Inter,system-ui,sans-serif">
        <p style="margin:0;font-size:14px;font-weight:600">Gostou? O próximo passo é rápido.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <a href="${href}" class="vai-iv-cta-main" style="background:#fff;color:#0f172a;font-weight:700;font-size:13px;padding:9px 14px;border-radius:10px;text-decoration:none">${label}</a>
          ${choiceLinks}
          ${whatsapp ? `<a href="${whatsapp}" target="_blank" rel="noopener" style="background:#16a34a;color:#fff;font-weight:700;font-size:13px;padding:9px 14px;border-radius:10px;text-decoration:none">Falar no WhatsApp</a>` : ""}
        </div>
      </div>
      <div class="vai-iv-bar" style="position:absolute;left:0;right:0;top:0;height:3px;background:rgba(255,255,255,.18)"><div class="vai-iv-fill" style="height:100%;width:0;background:#22d3ee;transition:width .2s linear"></div></div>
    </div>
    ${chapterButtons ? `<div class="vai-iv-chapters" style="display:flex;flex-wrap:wrap;gap:8px;margin-top:12px">${chapterButtons}</div>` : ""}
    ${captionsVtt ? `<button type="button" class="vai-iv-cc" style="margin-top:10px;border:1px solid rgba(255,255,255,.3);background:transparent;color:#e2e8f0;font-size:12px;padding:6px 10px;border-radius:8px;cursor:pointer">Legendas ligadas</button>` : ""}
  </div>
</section>
<script data-vai-interactive-video-runtime="v2">(function(){
  var current=document.currentScript;
  var section=current&&current.previousElementSibling;
  if(!section){var all=document.querySelectorAll('[data-vai-interactive-video]');section=all[all.length-1]}
  if(!section||section.getAttribute('data-vai-ready')==='1')return;
  section.setAttribute('data-vai-ready','1');
  var video=section.querySelector('.vai-iv-video'),cta=section.querySelector('.vai-iv-cta'),fill=section.querySelector('.vai-iv-fill');
  if(!video)return;
  var at=Number(section.getAttribute('data-cta-at'))||8,shown=false;
  try{
    var q=new URLSearchParams(location.search);
    var qAt=Number(q.get('iv_cta'));
    if(qAt>=1&&qAt<=120)at=qAt;
    var qLabel=q.get('iv_label');
    if(qLabel){var mainLink=section.querySelector('.vai-iv-cta-main');if(mainLink)mainLink.textContent=qLabel.slice(0,40)}
  }catch(e){}
  function reveal(){if(shown||!cta)return;shown=true;cta.style.display='flex';cta.setAttribute('data-vai-revealed','1')}
  video.addEventListener('timeupdate',function(){
    var duration=video.duration||0;
    if(fill&&duration>0)fill.style.width=Math.min(100,(video.currentTime/duration)*100).toFixed(1)+'%';
    if(video.currentTime>=at)reveal();
  });
  video.addEventListener('ended',reveal);
  Array.prototype.forEach.call(section.querySelectorAll('[data-vai-chapter]'),function(button){
    button.addEventListener('click',function(){
      var target=Number(button.getAttribute('data-vai-chapter'));
      if(!isFinite(target))return;
      try{video.currentTime=target}catch(e){}
      try{var playing=video.play();if(playing&&playing.catch)playing.catch(function(){})}catch(e){}
    });
  });
  var cc=section.querySelector('.vai-iv-cc');
  if(cc){
    cc.addEventListener('click',function(){
      var tracks=video.textTracks;
      if(!tracks||!tracks.length)return;
      var track=tracks[0];
      track.mode=track.mode==='showing'?'hidden':'showing';
      cc.textContent=track.mode==='showing'?'Legendas ligadas':'Legendas desligadas';
    });
  }
  if('IntersectionObserver'in window){var io=new IntersectionObserver(function(entries){entries.forEach(function(entry){if(entry.isIntersecting)io.disconnect()})},{threshold:.35});io.observe(video)}
})();</script>`;
}

/** Injeta uma única vez; devolve o HTML intacto quando não há vídeo válido. */
export function injectInteractiveVideo(html: string, input: InteractiveVideoInput | null): string {
  if (!html || !input?.videoSrc || !isAllowedVideoSrc(input.videoSrc)) return html;
  if (/data-vai-interactive-video/.test(html)) return html;
  const block = buildInteractiveVideoBlock(input);
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${block}\n</body>`) : `${html}\n${block}`;
}
