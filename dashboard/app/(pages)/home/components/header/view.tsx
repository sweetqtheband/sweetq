"use client";

import { breakpoint, isMobile } from "@/app/utils";
import { useSyncExternalStore } from "react";
import CSSVars from "@/app/components/css/var";

function subscribeViewport(onChange: () => void) {
  let timeout: ReturnType<typeof setTimeout>;
  const onResize = () => {
    clearTimeout(timeout);
    timeout = setTimeout(onChange, 1000);
  };
  window.addEventListener("resize", onResize);
  return () => {
    window.removeEventListener("resize", onResize);
    clearTimeout(timeout);
  };
}

const isMobileViewport = () => isMobile() || breakpoint("mobile");
const serverViewport = () => false;

export default function HeaderView({
  translations,
  headerImage,
  headerMobileImage,
  headerVideo,
  headerMobileVideo,
  children,
}: {
  translations: Record<string, string>;
  headerImage?: string;
  headerMobileImage?: string;
  headerVideo?: string;
  headerMobileVideo?: string;
  children?: React.ReactNode;
}) {
  const mobile = useSyncExternalStore(subscribeViewport, isMobileViewport, serverViewport);
  const image = mobile ? headerMobileImage : headerImage;
  const video = mobile ? headerMobileVideo : headerVideo;

  return (
    <>
      <CSSVars name="header-background-image" value={`url(${image})`}></CSSVars>
      <div className="sq-bg">
        <video className="sq-bg-video" autoPlay muted loop playsInline src={video}></video>
        <div className="sq-wrapper">{children}</div>
      </div>
    </>
  );
}
