import i18n from "@/app/services/translate";
import { HeaderComponent, GigsComponent, VideosComponent, NewsComponent, PressKitComponent, FooterComponent } from "./components";
import { getHomeContent, getPublicConfig } from "./data";
import StyleToHead from "@/app/components/style-to-head";
import { headers } from "next/headers";
import "./main.scss";

export default async function HomePage() {
  await i18n.init();

  const pathname = (await headers()).get("x-sweetq-pathname") || "/";
  const [config, content] = await Promise.all([
    getPublicConfig(pathname), getHomeContent(i18n.locale, pathname),
  ]);
  const now = new Date();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const currentTime = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
  const labels = {
    title: i18n.t("home.gigs.title"),
    next: i18n.t("home.gigs.next"),
    past: i18n.t("home.gigs.past"),
    show: i18n.t("home.gigs.show"),
    hide: i18n.t("home.gigs.hide"),
    empty: i18n.t("home.gigs.empty"),
    map: i18n.t("home.gigs.map"),
    free: i18n.t("home.gigs.free"),
    tickets: i18n.t("home.gigs.tickets"),
    more: i18n.t("home.gigs.more"),
    close: i18n.t("home.close"),
  };

  return (
    <div className="sq-home">
      <HeaderComponent i18n={i18n} config={config} socials={content.socials.filter((social) => social.placement !== "contact")} />
      <main>
        <GigsComponent gigs={content.gigs} labels={labels} today={today} currentTime={currentTime} />
        <VideosComponent videos={content.videos} title={i18n.t("home.videos.title")} close={labels.close} />
        <NewsComponent items={content.news} close={labels.close} watch={i18n.t("home.videos.watch")} />
        <PressKitComponent url={config.pressKitUrl} title={i18n.t("home.pressKit.title")} text={i18n.t("home.pressKit.text")} download={i18n.t("home.pressKit.download")} size={config.pressKitSize} locale={i18n.locale} />
      </main>
      <FooterComponent socials={content.socials} email={config.contactEmail} title={i18n.t("home.contact")} />
      <StyleToHead />
    </div>
  );
}
