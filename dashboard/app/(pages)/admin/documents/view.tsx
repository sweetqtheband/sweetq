"use client";

import axios from "axios";
import { useRouter } from "next/navigation";
import ListLayout, { type ListLayoutProps } from "@/app/components/layouts/list-layout";
import { Documents } from "@/app/services/documents";
import { useToast } from "@/app/hooks/toast";

export default function DocumentsView(params: Readonly<ListLayoutProps>) {
  const router = useRouter();
  const methods = Documents.getMethods(router);
  const { addToast } = useToast();
  const onSave: NonNullable<ListLayoutProps["onSave"]> = async (data, files, ids) => {
    try {
      const result = await methods.onSave(data, files, ids);
      if (result) addToast({ kind: "success", lowContrast: true, role: "status", title: params.translations?.documentSaved });
      else addToast({ kind: "error", lowContrast: true, role: "alert", title: params.translations?.documentSaveError || "Error" });
      return result;
    } catch (cause) {
      console.error("Error saving document:", cause);
      const code: unknown = axios.isAxiosError(cause) ? cause.response?.data?.err : undefined;
      addToast({ kind: "error", lowContrast: true, role: "alert",
        title: (typeof code === "string" && params.translations?.[code]) || params.translations?.documentSaveError || "Error" });
      return false;
    }
  };
  const onDelete = async (ids: string[]) => {
    try {
      await Documents.deleteSelected(ids);
      router.refresh();
      addToast({ kind: "success", lowContrast: true, role: "status", title: params.translations?.documentDeleted });
      return true;
    } catch (cause) {
      console.error("Error deleting documents:", cause);
      addToast({ kind: "error", lowContrast: true, role: "alert",
        title: (axios.isAxiosError(cause) && cause.response?.status === 409
          ? params.translations?.documentInUse
          : params.translations?.deleteError) || "Error" });
      return false;
    }
  };
  return <ListLayout {...params} methods={methods} onSave={onSave} onDelete={onDelete} />;
}
