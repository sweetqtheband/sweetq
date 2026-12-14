import axios from "./_db";
import { BaseList } from "./_list";
import { FIELD_TYPES } from "../constants";
import { s3File } from "../utils";
import type { Video } from "@/types/video";
import { localizedText } from "./content-localization";
import { youtubeThumbnail } from "@/app/(pages)/home/links";

export const Types = {
  _id: FIELD_TYPES.HIDDEN,
  homeLegacyKey: FIELD_TYPES.HIDDEN,
  title: FIELD_TYPES.TEXT,
  url: FIELD_TYPES.TEXT,
  video: FIELD_TYPES.VIDEO_UPLOADER,
  image: FIELD_TYPES.IMAGE_UPLOADER,
  coverUrl: FIELD_TYPES.TEXT,
  ordering: FIELD_TYPES.NUMBER,
  published: FIELD_TYPES.BOOLEAN,
  publishAt: FIELD_TYPES.DATE_HOUR_LABEL,
};

export const Options = {
  title: { language: true },
  video: { path: "/video/home" },
  image: { path: "/imgs/videos" },
};

const fields = {
  titles: {
    title: "fields.title",
    url: "fields.videoUrl",
    video: "fields.homeVideoFile",
    image: "fields.cover",
    coverUrl: "fields.coverUrl",
    ordering: "fields.ordering",
    published: "fields.published",
    publishAt: "fields.publishAt",
  },
  types: Types,
  options: Options,
};

export const Videos = {
  ...BaseList(axios.create({ baseURL: `${process.env.NEXT_PUBLIC_API_URI}/videos` })),
  fields,
  parseAll: (data: Video[] = []) => data.map((item) => {
    const automaticCover = youtubeThumbnail(item.url);
    const coverUrl = item.homeLegacyKey && item.coverUrl === automaticCover ? undefined : item.coverUrl;
    return {
      ...item,
      title: localizedText(item.title ?? "", "título"),
      coverUrl,
      thumbnail: item.image ? s3File(`${Options.image.path}/${item.image}`) : coverUrl || automaticCover,
    };
  }),
};
