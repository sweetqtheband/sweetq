import { parseVideos } from "@/app/(pages)/home/video-config";
import { ObjectId } from "mongodb";

type Model = {
  _id: string;
  name: string;
  description: object;
  keywords: object;
  robots: string;
  created: Date;
  from?: Date;
  default?: boolean;
  logo?: string;
  headerImage?: string;
  headerImageMobile?: string;
  headerVideo?: string;
  headerVideoMobile?: string;
  spotifyId?: string;
  homeVideos?: string;
  pressKitUrl?: string;
  pressKitDocument?: string | null;
  contactEmail?: string;
  linksTitle?: object;
  linksSubtitle?: object;
  linksImage?: string;
};
export const Model = (data: any): Model => {
  const obj = {} as Model;

  if (data._id) {
    obj._id = String(data._id);
  }

  if (data.name) {
    obj.name = String(data.name);
  }

  if (data.description) {
    obj.description = data.description;
  }

  if (data.keywords) {
    obj.keywords = data.keywords;
  }

  if (data.robots) {
    obj.robots = data.robots;
  }

  if (data.from) {
    obj.from = new Date(data.from);
  }

  if (!data.created) {
    obj.created = new Date();
  } else {
    obj.created = new Date(data.created);
  }

  if (data.default) {
    obj.default = Boolean(data.default);
  }

  if (data.logo) {
    obj.logo = String(data.logo);
  }

  if (data.headerImage) {
    obj.headerImage = String(data.headerImage);
  }

  if (data.headerImageMobile) {
    obj.headerImageMobile = String(data.headerImageMobile);
  }

  if (data.headerVideo) {
    obj.headerVideo = String(data.headerVideo);
  }

  if (data.headerVideoMobile) {
    obj.headerVideoMobile = String(data.headerVideoMobile);
  }

  if (data.spotifyId) {
    obj.spotifyId = String(data.spotifyId);
  }

  if (data.homeVideos) {
    parseVideos(data.homeVideos);
    obj.homeVideos = String(data.homeVideos);
  }
  if (data.pressKitUrl) obj.pressKitUrl = String(data.pressKitUrl);
  if (data.pressKitDocument === "none" || data.pressKitDocument === null) {
    obj.pressKitDocument = null;
  } else if (data.pressKitDocument && data.pressKitDocument !== "legacy") {
    if (!ObjectId.isValid(String(data.pressKitDocument))) throw new Error("Documento de prensa inválido");
    obj.pressKitDocument = String(data.pressKitDocument);
  }
  if (data.contactEmail) obj.contactEmail = String(data.contactEmail);
  if (data.linksTitle) obj.linksTitle = data.linksTitle;
  if (data.linksSubtitle) obj.linksSubtitle = data.linksSubtitle;
  if (data.linksImage) obj.linksImage = String(data.linksImage);

  return obj;
};
