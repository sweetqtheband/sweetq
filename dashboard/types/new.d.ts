import { ObjectId } from "mongodb";
import type { LocalizedText } from "@/app/services/content-localization";

export type New = {
  _id: ObjectId;
  title: string | LocalizedText;
  subtitle?: string | LocalizedText;
  type: string;
  text: string | LocalizedText;
  image?: string;
  button?: boolean;
  buttonText?: string | LocalizedText;
  link?: string;
  linkType?: string;
  published: boolean;
  publishAt?: Date;
};
