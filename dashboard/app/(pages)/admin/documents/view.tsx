"use client";

import { InlineNotification } from "@carbon/react";
import axios from "axios";
import { useState } from "react";
import { useRouter } from "next/navigation";
import ListLayout, { type ListLayoutProps } from "@/app/components/layouts/list-layout";
import { Documents } from "@/app/services/documents";

export default function DocumentsView(params: Readonly<ListLayoutProps>) {
  const router = useRouter();
  const methods = Documents.getMethods(router);
  const [error, setError] = useState("");
  const onSave: NonNullable<ListLayoutProps["onSave"]> = async (data, files, ids) => {
    setError("");
    try {
      return await methods.onSave(data, files, ids);
    } catch (cause) {
      console.error("Error saving document:", cause);
      const code: unknown = axios.isAxiosError(cause) ? cause.response?.data?.err : undefined;
      setError((typeof code === "string" && params.translations?.[code]) || params.translations?.documentSaveError || "Error");
      return false;
    }
  };
  const onDelete = async (ids: string[]) => {
    setError("");
    try {
      await Documents.deleteSelected(ids);
      router.refresh();
      return true;
    } catch (cause) {
      console.error("Error deleting documents:", cause);
      setError(axios.isAxiosError(cause) && cause.response?.status === 409
        ? params.translations?.documentInUse || ""
        : params.translations?.deleteError || "");
      return false;
    }
  };
  return <>
    {error && <InlineNotification kind="error" title={error} onCloseButtonClick={() => setError("")} />}
    <ListLayout {...params} methods={methods} onSave={onSave} onDelete={onDelete} />
  </>;
}
