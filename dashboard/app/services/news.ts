import axios from "./_db";
import { BaseList } from "./_list";
import type { New } from "@/types/new";
import { FIELD_TYPES } from "../constants";
import { s3File } from "../utils";
import { localizedText } from "./content-localization";
import { normalizeNewsType } from "@/app/models/news";

export const Types = {
  _id: FIELD_TYPES.HIDDEN,
  homeLegacyKey: FIELD_TYPES.HIDDEN,
  title: FIELD_TYPES.TEXT,
  subtitle: FIELD_TYPES.TEXT,
  type: FIELD_TYPES.SELECT,
  text: FIELD_TYPES.TEXTAREA,
  image: FIELD_TYPES.IMAGE_UPLOADER,
  button: FIELD_TYPES.BOOLEAN,
  buttonText: FIELD_TYPES.TEXT,
  link: FIELD_TYPES.TEXT,
  linkType: FIELD_TYPES.SELECT,
  published: FIELD_TYPES.BOOLEAN,
  publishAt: FIELD_TYPES.DATE_HOUR_LABEL,
};

export const Options = {
  title: { language: true },
  subtitle: { language: true },
  text: { language: true },
  buttonText: { language: true },
  image: { path: "/imgs/news" },
  type: {
    options: [
      {
        id: "news",
        value: "news.types.news",
      },
      {
        id: "release",
        value: "news.types.release",
      },
      {
        id: "gig",
        value: "news.types.gig",
      },
      {
        id: "video",
        value: "news.types.video",
      },
      {
        id: "contest",
        value: "news.types.contest",
      },
    ],
  },
  linkType: {
    options: [
      {
        id: "link",
        value: "fields.link",
      },
      {
        id: "youtube",
        value: "fields.social.youtube",
      },
      {
        id: "spotify",
        value: "fields.social.spotify",
      },
    ],
  },
};

// Fields
const fields = {
  titles: {
    title: "fields.title",
    subtitle: "fields.subtitle",
    type: "fields.type",
    text: "fields.text",
    image: "fields.image",
    button: "fields.button",
    buttonText: "fields.buttonText",
    link: "fields.link",
    linkType: "fields.linkType",
    published: "fields.published",
    publishAt: "fields.publishAt",
  },
  types: Types,
  options: Options,
};

// Parse all method
const parseAll = (data: New[] = []) =>
  data.map((item: any) => {
    return {
      ...item,
      type: normalizeNewsType(item.type),
      title: localizedText(item.title ?? "", "título"),
      subtitle: localizedText(item.subtitle ?? "", "subtítulo"),
      text: localizedText(item.text ?? "", "contenido"),
      buttonText: localizedText(item.buttonText ?? "", "texto del botón"),
      thumbnail: item.image ? s3File(`${News.fields.options.image.path}/${item.image}`) : undefined,
    };
  });

export const News = {
  ...BaseList(
    axios.create({
      baseURL: `${process.env.NEXT_PUBLIC_API_URI}/news`,
    })
  ),
  fields,
  parseAll,
};
