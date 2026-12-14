import { ObjectId } from "mongodb";
import type { LocalizedText } from "@/app/services/content-localization";

export type Video = {
  _id: ObjectId;
  title: string | LocalizedText;
  url?: string;
  video?: string;
  image?: string;
  coverUrl?: string;
  homeLegacyKey?: string;
  ordering: number;
  published: boolean;
  publishAt?: Date;
};
