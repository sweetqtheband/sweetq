import type { HomeVideo } from "../../data";
import { safeUrl, youtubeEmbed, youtubeThumbnail } from "../../links";
import MediaDialog from "../media-dialog";
import Image from "next/image";
import "./videos.scss";

export default function VideosComponent({ videos, title, close }: { videos: HomeVideo[]; title: string; close: string }) {
  if (!videos.length) return null;
  return (
    <section className="sq-section sq-videos">
      <h2 className="sq-subtitle">{title}</h2>
      <div className="sq-videos-list">
        {videos.map((video) => {
          const src = video.source === "file" ? safeUrl(video.url) : youtubeEmbed(video.url);
          const cover = safeUrl(video.cover) || youtubeThumbnail(video.source === "file" ? undefined : video.url);
          if (!src) {
            console.error(`Vídeo con URL inválida: ${video.title}`);
            return null;
          }
          return (
            <article key={video.url} className="sq-video-card">
              <MediaDialog src={src} title={video.title} closeLabel={close} kind={video.source === "file" ? "video" : "embed"}>
                <span className="sq-video-frame">
                  {cover && <Image unoptimized width={480} height={270} src={cover} alt="" loading="lazy" />}
                  <span className="sq-video-play icon-play" aria-hidden="true" />
                </span>
                <span className="sq-video-title">{video.title}</span>
              </MediaDialog>
            </article>
          );
        })}
      </div>
    </section>
  );
}
