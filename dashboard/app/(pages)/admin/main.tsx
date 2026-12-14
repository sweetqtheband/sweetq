"use client";

import { Menu } from "@/app/components";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Auth } from "@/app/services/auth";
import { Layout } from "@/app/services/layoutHelpers";
import Loader from "./loading";
import "./main.scss";

export default function Main({
  translations,
  children,
}: Readonly<{
  translations: Record<string, string>;
  children: React.ReactNode;
}>) {
  const pathname = usePathname();
  const router = useRouter();
  const showMenu = Layout.hasAdminMenu(pathname);
  const [authorizedPath, setAuthorizedPath] = useState<string | null>(null);
  const [previousPath, setPreviousPath] = useState(pathname);
  if (previousPath !== pathname) {
    setPreviousPath(pathname);
    setAuthorizedPath(null);
  }
  const showViewport = !showMenu || authorizedPath === pathname;

  useEffect(() => {
    let active = true;
    const authValid = async () => {
      const isAuth = await Auth.isAuth();
      if (active) {
        setAuthorizedPath(Layout.isAdmin(pathname) && isAuth ? pathname : null);
        if (!isAuth) {
          router.push("/admin/login");
          router.refresh();
        }
      }
    };
    if (showMenu) {
      authValid();
    }
    return () => {
      active = false;
    };
  }, [showMenu, pathname, router]);

  const viewportClass = showMenu ? "viewport with-menu" : "viewport";
  return (
    <>
      {showMenu && showViewport ? <Menu translations={translations}></Menu> : null}
      {showViewport ? (
        <Suspense fallback={<Loader />}>
          <div className={viewportClass}>{children}</div>
        </Suspense>
      ) : null}
    </>
  );
}
