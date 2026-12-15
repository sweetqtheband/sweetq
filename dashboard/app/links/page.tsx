import i18n from "@/app/services/translate";
import { getPublicConfig } from "@/app/(pages)/home/data";
import { localizeContent } from "@/app/services/content-localization";
import { getLinksContent } from "./data";
import "./style.scss";

export default async function LinksPage() {
  await i18n.init();
  const [config, items] = await Promise.all([getPublicConfig("/links"), getLinksContent(i18n.locale)]);
  const primary = items.filter((item) => item.button === "primary");
  const secondary = items.filter((item) => item.button === "secondary");
  return (
    <main className="link-page">
      <div className="link-page__wrapper">
        <header className="link-page__header">
          <div className="link-page__image" role="img" aria-label="Sweet Q"
            style={{ backgroundImage: `url("${config.linksImage || "/imgs/links/header.webp"}")` }} />
          <h1>{localizeContent(config.linksTitle, i18n.locale) || "Sweet Q"}</h1>
          <h2>{localizeContent(config.linksSubtitle, i18n.locale)}</h2>
        </header>
        <div className="link-page__groups">
          {[primary, secondary].map((group, index) => group.length ? (
            <div className="link-page__group" key={index}>
              {group.map((item) => (
                <a key={item.id} className={`link-page__button link-page__button--${item.button}`}
                  href={item.url} target="_blank" rel="noopener noreferrer">
                  <span className={`link-page__icon link-page__icon--${item.icon}`} aria-hidden="true">
                    {item.icon !== "none" ? <span className={`icon-${item.icon}`} /> : null}
                  </span>
                  <span className="link-page__text">{item.title}</span>
                </a>
              ))}
            </div>
          ) : null)}
        </div>
      </div>
    </main>
  );
}
