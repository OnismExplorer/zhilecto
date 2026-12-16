import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "知拾 · Zhilecto",
    short_name: "知拾",
    description: "拾起点滴，积累成知。个人面试题库与知识复习。",
    lang: "zh-CN",
    start_url: "/today",
    display: "standalone",
    background_color: "#f6f5ef",
    theme_color: "#f6f5ef",
    // Shared from any app on the phone (text or a link): lands on /capture to become a question or a note.
    share_target: { action: "/capture", method: "GET", params: { title: "title", text: "text", url: "url" } },
    icons: [
      { src: "/brand/app-icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/app-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
