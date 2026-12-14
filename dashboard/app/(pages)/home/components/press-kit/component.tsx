import { safeUrl } from "../../links";

export default function PressKitComponent({ url, title, text, download, size, locale }: {
  url?: string; title: string; text: string; download: string; size?: number; locale?: string;
}) {
  const link = url && /^\/s\/[A-Za-z0-9_-]{1,64}$/.test(url) ? url : safeUrl(url);
  if (!link) return null;
  let sizeLabel: string | undefined;
  if (typeof size === "number" && Number.isFinite(size) && size >= 0) {
    const units = ["B", "KB", "MB", "GB", "TB"];
    let value = size;
    let unit = 0;
    while (value >= 1000 && unit < units.length - 1) {
      value /= 1000;
      unit++;
    }
    sizeLabel = `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value)} ${units[unit]}`;
  }
  return (
    <section className="sq-section sq-press-kit">
      <div className="sq-wrapper">
        <h2 className="sq-subtitle">{title}</h2>
        <p>{text}</p>
        <a className="sq-primary-link" href={link}>{download}{sizeLabel && ` (${sizeLabel})`}</a>
      </div>
    </section>
  );
}
