import { ObjectId } from "mongodb";

export type ConfigType = {
  _id: ObjectId;
  name: string;
  description: object;
  keywords: object;
  robots: string;
  created: Date;
  from: Date;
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
};
