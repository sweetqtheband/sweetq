export const dynamic = "force-dynamic";

import RootView from "./view";
import { Config } from "./services/config";
import { getPublicConfig } from "./(pages)/home/data";
import "./reset.scss";
import "./globals.scss";

export async function generateMetadata() {
  const config = await getPublicConfig();
  return {
    ...Config.faviconMetadata,
    title: "Sweet Q",
    description: config.description?.es,
    keywords: config.keywords?.es,
    robots: config.robots || "index, follow",
    alternates: { canonical: process.env.NEXT_PUBLIC_URL },
  };
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body>
        <RootView>{children}</RootView>
      </body>
    </html>
  );
}
