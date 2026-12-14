"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { WindowContext } from "./context";
import { getClasses, isMobile } from "./utils";
import { ToastProvider } from "./providers/toast";

const subscribeMobile = () => () => {};
const serverMobile = () => false;

export default function RootView({ children }: { children: React.ReactNode }) {
  const mobile = useSyncExternalStore(subscribeMobile, isMobile, serverMobile);
  const classes = getClasses({ mobile });
  const [windowState, setWindowState] = useState({
    open: false,
    resizing: false,
  });

  useEffect(() => {
    const adjustVH = () => {
      const vh = window.innerHeight * 0.01;
      document.documentElement.style.setProperty("--vh", `${vh}px`);
    };

    adjustVH();
    window.addEventListener("resize", adjustVH);
    return () => window.removeEventListener("resize", adjustVH);
  }, []);

  useEffect(() => {
    const resizeHandler = () => {
      setWindowState((prev) => ({ ...prev, resizing: true }));
      setTimeout(() => setWindowState((prev) => ({ ...prev, resizing: false })), 1000);
    };

    window.addEventListener("resize", resizeHandler);
    return () => window.removeEventListener("resize", resizeHandler);
  }, []);

  useEffect(() => {
    const onClickHandle = () => {
      setWindowState((prev) => ({ ...prev, open: true }));
    };

    document.documentElement.addEventListener("click", onClickHandle);

    return () => {
      document.documentElement.removeEventListener("click", onClickHandle);
    };
  }, []);

  return (
    <WindowContext.Provider value={windowState}>
      <ToastProvider>
        <div className={classes}>{children}</div>
      </ToastProvider>
    </WindowContext.Provider>
  );
}
