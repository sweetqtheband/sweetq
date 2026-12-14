import sanitizeHtml from "sanitize-html";
import type { HomeNews } from "../../data";
import { safeUrl, youtubeEmbed } from "../../links";
import MediaDialog from "../media-dialog";
import Image from "next/image";

export default function NewsComponent({ items, close, watch }: { items: HomeNews[]; close: string; watch: string }) {
  return items.map((item) => {
    const link = safeUrl(item.link);
    const video = item.type === "video" || item.linkType === "youtube" ? youtubeEmbed(item.link) : undefined;
    const actionType = item.linkType === "spotify" ? "spotify"
      : item.linkType === "youtube" || (item.type === "video" && video) ? "youtube" : "default";
    const actionIcon = actionType === "default" ? (item.type === "gig" ? "gigs" : undefined) : actionType;
    const legacy = (value?: string) => value && /^[a-z]+\.[\w.]+$/.test(value);
    if (legacy(item.title) || legacy(item.text)) {
      console.warn(`Noticia ${item.id}: faltan traducciones del contenido antiguo`);
      return null;
    }
    return (
      <section className="sq-section sq-news" key={item.id}>
        <div className="sq-wrapper sq-news-content">
          {video ? (
            <MediaDialog src={video} title={item.title} closeLabel={close}>
              <span className={`sq-news-video-frame${item.image ? "" : " sq-news-video-frame--empty"}`}>
                {item.image && <Image unoptimized width={600} height={400} src={item.image} alt="" loading="lazy" />}
                <span className="sq-news-play icon-play" aria-hidden="true" />
              </span>
              <span className="visually-hidden">{watch}</span>
            </MediaDialog>
          ) : item.image ? <Image unoptimized width={600} height={400} src={item.image} alt="" loading="lazy" /> : null}
          <div>
            <h2 className="sq-subtitle">{item.title}</h2>
            {item.subtitle && !legacy(item.subtitle) && <h3>{item.subtitle}</h3>}
            <div dangerouslySetInnerHTML={{ __html: sanitizeHtml(item.text || "", {
              allowedTags: ["p", "br", "strong", "b", "em", "i", "ul", "ol", "li", "a", "span"],
              allowedAttributes: { a: ["href", "title"], span: ["class"] },
              allowedSchemes: ["http", "https", "mailto"],
            }) }} />
            {link && item.showButton && item.buttonText && !legacy(item.buttonText) &&
              <a className={`sq-news-action sq-news-action--${actionType}`} href={link} target="_blank" rel="noopener noreferrer">
                {actionIcon && <span className={`sq-news-action-icon icon-${actionIcon}`} aria-hidden="true" />}
                <span className="sq-news-action-text">{item.buttonText}</span>
              </a>}
          </div>
        </div>
      </section>
    );
  });
}
