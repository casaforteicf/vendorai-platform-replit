import { describe, expect, it } from "vitest";
import { buildMetaVideoData } from "./meta-ads-campaign-publish";

describe("criativo de vídeo da Meta", () => {
  it("monta video_data com id, textos, link e CTA", () => {
    const data = buildMetaVideoData({
      videoId: "123456",
      message: "Texto principal do anúncio",
      title: "Título",
      description: "Descrição",
      link: "https://lp.appvendorai.com/?utm_campaign=vai_abc&utm_content=v1",
      ctaType: "LEARN_MORE",
    });
    expect(data).toEqual({
      video_id: "123456",
      message: "Texto principal do anúncio",
      title: "Título",
      link_description: "Descrição",
      call_to_action: { type: "LEARN_MORE", value: { link: "https://lp.appvendorai.com/?utm_campaign=vai_abc&utm_content=v1" } },
    });
  });

  it("usa CONTACT_US quando o destino é WhatsApp", () => {
    const data = buildMetaVideoData({
      videoId: "1", message: "m", title: "t", description: "d",
      link: "https://wa.me/5511999998888", ctaType: "CONTACT_US",
    });
    expect(data.call_to_action.type).toBe("CONTACT_US");
  });
});
