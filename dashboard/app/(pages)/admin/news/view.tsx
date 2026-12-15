"use client";

import ListLayout, { type ListLayoutProps } from "@/app/components/layouts/list-layout";
import { News } from "@/app/services/news";
import { publicationDateRenders } from "@/app/services/publication-display";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { useToast } from "@/app/hooks/toast";
import axios from "axios";

export default function NewsView(params: Readonly<ListLayoutProps>) {
  const router = useRouter();
  const methods = News.getMethods(router);
  const { addToast } = useToast();
  const [isLoading, setIsLoading] = useState(false);
  const [isWaiting, setIsWaiting] = useState(false);
  const renders = useMemo(() => publicationDateRenders(params.translations ?? {}), [params.translations]);

  const setIsLoadingHandler = useCallback((loading: boolean) => {
    setIsLoading(loading);
  }, []);
  const setIsWaitingHandler = useCallback((waiting: boolean) => {
    setIsWaiting(waiting);
  }, []);
  const onSave = useCallback(async (data: Record<string, unknown>, files: Record<string, unknown[]>) => {
    try {
      return await methods.onSave(data, files);
    } catch (error) {
      addToast({ kind: "error", lowContrast: true, role: "alert", title: params.translations?.saveError,
        subtitle: axios.isAxiosError(error) ? error.response?.data?.err || error.message : String(error) });
      throw error;
    }
  }, [methods, addToast, params.translations?.saveError]);


  return (
    <ListLayout
      {...params}
      methods={methods}
      renders={renders}
      onSave={onSave}
      onDelete={methods.onDelete}
      onCopy={methods.onCopy}
      isLoading={isLoading}
      isWaiting={isWaiting}
      setIsLoading={setIsLoadingHandler}
      setIsWaiting={setIsWaitingHandler}
      publishNowLabel={params.translations?.publishNow}
    />
  );
}
