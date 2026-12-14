export function safeUrl(value?: string): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function youtubeId(value?: string): string | undefined {
  const link = safeUrl(value);
  if (!link) return undefined;
  const url = new URL(link);
  let id: string | null = null;
  if (["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com",
    "youtube-nocookie.com", "www.youtube-nocookie.com"].includes(url.hostname)) {
    id = /^\/(embed|shorts|live)\//.test(url.pathname) ? url.pathname.split("/")[2] : url.searchParams.get("v");
  } else if (url.hostname === "youtu.be") {
    id = url.pathname.slice(1);
  }
  return id && /^[\w-]{11}$/.test(id) ? id : undefined;
}

export function youtubeEmbed(value?: string): string | undefined {
  const id = youtubeId(value);
  return id ? `https://www.youtube-nocookie.com/embed/${id}?rel=0&autoplay=1` : undefined;
}

export function youtubeThumbnail(value?: string): string | undefined {
  const id = youtubeId(value);
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : undefined;
}

export function googleMapEmbed(value?: string): string | undefined {
  const link = safeUrl(value);
  if (!link) return undefined;
  const url = new URL(link);
  return url.protocol === "https:" && ["www.google.com", "maps.google.com"].includes(url.hostname)
    && url.pathname.startsWith("/maps/embed") ? link : undefined;
}
