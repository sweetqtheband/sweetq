import { Collection, Document } from "mongodb";
import { tracksSvc } from "./tracks";
import { gigsSvc } from "./gigs";
import { bandsSvc } from "./bands";
import { cacheSvc } from "./cache";
import { newsSvc } from "./news";
import { followersSvc } from "./followers";
import { followingsSvc } from "./followings";
import { citiesSvc } from "./cities";
import { statesSvc } from "./states";
import { tagsSvc } from "./tags";
import { instagramSvc } from "./instagram";
import { instagramPostsSvc } from "./instagramPosts";
import { usersSvc } from "./users";
import { userProfilesSvc } from "./userProfiles";
import { countriesSvc } from "./countries";
import { layoutsSvc } from "./layouts";
import { messagesSvc } from "./messages";
import { configSvc } from "./config";
import { routesSvc } from "./routes";
import { socialNetworksSvc } from "./socialNetworks";
import { documentsSvc } from "./documents";
import { camelCase } from "@/app/utils";
import { filtersSvc } from "./filters";
import { videosSvc } from "./videos";
import { linkPageSvc } from "./linkPage";
type FactoryType = {
  [key: string]: (collection: Collection<Document>) => any;
};

let factory: FactoryType = {
  bands: bandsSvc,
  cache: cacheSvc,
  cities: citiesSvc,
  config: configSvc,
  countries: countriesSvc,
  filters: filtersSvc,
  followers: followersSvc,
  followings: followingsSvc,
  gigs: gigsSvc,
  instagram: instagramSvc,
  instagramPosts: instagramPostsSvc,
  layouts: layoutsSvc,
  linkPage: linkPageSvc,
  messages: messagesSvc,
  news: newsSvc,
  routes: routesSvc,
  states: statesSvc,
  tags: tagsSvc,
  tracks: tracksSvc,
  videos: videosSvc,
  userProfiles: userProfilesSvc,
  users: usersSvc,
  socialNetworks: socialNetworksSvc,
  documents: documentsSvc,
};

export const FactorySvc = (collectionName: string, collection: Collection<Document>) =>
  factory[camelCase(collectionName)](collection);
