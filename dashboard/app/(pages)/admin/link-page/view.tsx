"use client";

import ListLayout, { type ListLayoutProps } from "@/app/components/layouts/list-layout";
import { LinkPage } from "@/app/services/linkPage";
import { useToast } from "@/app/hooks/toast";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button, InlineNotification } from "@carbon/react";
import { useCallback, useState } from "react";
import axios from "axios";
import "./page.scss";

type IconOption = { id: string; text: string };

function IconOption({ id, text }: Readonly<IconOption>) {
  return <span className="link-page-icon-option">
    <span className={`link-page-icon-option__icon${id === "none" ? "" : ` icon-${id}`}`} aria-hidden="true" />
    <span>{text}</span>
  </span>;
}

const renders = {
  icon: {
    itemToElement: IconOption,
    renderSelectedItem: (item: IconOption) => <IconOption {...item} />,
  },
};

export default function LinkPageView(params: Readonly<ListLayoutProps>) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const canSort = !searchParams.get("query") && !searchParams.get("sort") && !searchParams.get("filter");
  const methods = LinkPage.getMethods(router);
  const { addToast } = useToast();
  const [isLoading, setIsLoading] = useState(false);
  const [isWaiting, setIsWaiting] = useState(false);
  const onSave = useCallback(async (data: Record<string, unknown>, files: Record<string, unknown[]>) => {
    try {
      return await methods.onSave(data, files);
    } catch (error) {
      addToast({ kind: "error", lowContrast: true, role: "alert", title: params.translations?.saveError,
        subtitle: axios.isAxiosError(error) ? error.response?.data?.err || error.message : String(error) });
      throw error;
    }
  }, [methods, addToast, params.translations?.saveError]);
  const onSort = useCallback(async (items: Array<{ _id: string }>, previous: Array<{ _id: string }>) => {
    try {
      await axios.post("/api/link-page/order", {
        original: previous.map((item) => item._id),
        reordered: items.map((item) => item._id),
      });
      router.refresh();
    } catch (error) {
      addToast({ kind: "error", lowContrast: true, role: "alert", title: params.translations?.saveError,
        subtitle: axios.isAxiosError(error) ? error.response?.data?.err || error.message : String(error) });
      router.refresh();
      throw error;
    }
  }, [router, addToast, params.translations?.saveError]);
  return <>
    {!canSort && <>
      <InlineNotification kind="info" lowContrast hideCloseButton title={params.translations?.sortUnavailable} />
      <Button kind="ghost" onClick={() => {
        const next = new URLSearchParams(searchParams);
        for (const key of ["query", "sort", "sortDir", "filter", "page"]) next.delete(key);
        router.replace(`${pathname}${next.size ? `?${next}` : ""}`);
      }}>{params.translations?.resetSort}</Button>
    </>}
    <ListLayout {...params} methods={methods} renders={renders} onSave={onSave} onDelete={methods.onDelete}
      onCopy={methods.onCopy} sortable={canSort} onSort={onSort} isLoading={isLoading}
      isWaiting={isWaiting} setIsLoading={setIsLoading} setIsWaiting={setIsWaiting} />
  </>;
}
