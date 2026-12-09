import type { OgCacheEntry } from "../types";

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderOgHtml(entry: OgCacheEntry): string {
  const hasVideo = Boolean(entry.videoUrl);
  const metaTags: string[] = [
    `<meta charset="utf-8">`,
    `<meta name="theme-color" content="${escapeHtml(entry.themeColor)}">`,
    `<meta property="og:site_name" content="${escapeHtml(entry.siteName)}">`,
    `<meta property="og:title" content="${escapeHtml(entry.title)}">`,
    `<meta property="og:description" content="${escapeHtml(entry.description)}">`,
    `<meta property="og:url" content="${escapeHtml(entry.originalUrl)}">`,
    `<meta property="og:type" content="${hasVideo ? "video.other" : "article"}">`,
    `<meta name="twitter:card" content="${hasVideo ? "player" : "summary_large_image"}">`,
  ];

  if (entry.imageUrl) {
    const safeImage = escapeHtml(entry.imageUrl);
    metaTags.push(`<meta property="og:image" content="${safeImage}">`);
    metaTags.push(`<meta name="twitter:image" content="${safeImage}">`);
  }

  if (entry.videoUrl) {
    const safeVideo = escapeHtml(entry.videoUrl);
    const safeVideoType = escapeHtml(entry.videoType ?? "video/mp4");
    metaTags.push(`<meta property="og:video" content="${safeVideo}">`);
    metaTags.push(`<meta property="og:video:url" content="${safeVideo}">`);
    metaTags.push(`<meta property="og:video:secure_url" content="${safeVideo}">`);
    metaTags.push(`<meta property="og:video:type" content="${safeVideoType}">`);
    metaTags.push(`<meta name="twitter:player:stream" content="${safeVideo}">`);
    metaTags.push(`<meta name="twitter:player:stream:content_type" content="${safeVideoType}">`);
    if (entry.width && entry.width > 0) {
      metaTags.push(`<meta property="og:video:width" content="${entry.width}">`);
      metaTags.push(`<meta name="twitter:player:width" content="${entry.width}">`);
    }
    if (entry.height && entry.height > 0) {
      metaTags.push(`<meta property="og:video:height" content="${entry.height}">`);
      metaTags.push(`<meta name="twitter:player:height" content="${entry.height}">`);
    }
  }

  const safeRedirect = escapeHtml(entry.originalUrl);

  return `<!DOCTYPE html>
<html lang="en">
<head>
${metaTags.join("\n")}
<meta http-equiv="refresh" content="0;url=${safeRedirect}">
<title>${escapeHtml(entry.title)}</title>
</head>
<body>
<a href="${safeRedirect}">Open original post</a>
</body>
</html>`;
}
