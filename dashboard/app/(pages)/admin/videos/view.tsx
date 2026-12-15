"use client";

import ListLayout, { type ListLayoutProps } from "@/app/components/layouts/list-layout";
import { Videos } from "@/app/services/videos";
import { publicationDateRenders } from "@/app/services/publication-display";
import { useToast } from "@/app/hooks/toast";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import axios from "axios";

export default function VideosView(params: Readonly<ListLayoutProps>) {
  const router = useRouter();
  const { addToast } = useToast();
  const methods = Videos.getMethods(router);
  const [isLoading, setIsLoading] = useState(false);
  const [isWaiting, setIsWaiting] = useState(false);
  const renders = useMemo(() => publicationDateRenders(params.translations ?? {}), [params.translations]);
  const onSave = useCallback(async (data: Record<string, unknown>, files: Record<string, unknown[]>) => {
    try {
      return await methods.onSave(data, files);
    } catch (error) {
      addToast({ kind: "error", lowContrast: true, role: "alert", title: params.translations?.saveError,
        subtitle: axios.isAxiosError(error) ? error.response?.data?.err || error.message : String(error) });
      throw error;
    }
  }, [methods, addToast, params.translations?.saveError]);
  return <ListLayout {...params} methods={methods} renders={renders} onSave={onSave} onDelete={methods.onDelete}
    onCopy={methods.onCopy} publishNowLabel={params.translations?.publishNow} isLoading={isLoading}
    isWaiting={isWaiting} setIsLoading={setIsLoading} setIsWaiting={setIsWaiting} />;
}
