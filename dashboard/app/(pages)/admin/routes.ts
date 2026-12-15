import { Route } from "@/types/route";

export const routes: Route[] = [
  {
    text: "instagram",
    children: [
      {
        text: "followers",
        path: "/admin/instagram/followers",
      },
      {
        text: "following",
        path: "/admin/instagram/followings",
      },
    ],
  },
  {
    text: "gmail",
    path: "/admin/gmail",
  },
  {
    text: "short-links",
    path: "/admin/short-links",
  },
  {
    text: "link-page",
    path: "/admin/link-page",
  },
  {
    text: "tracks",
    path: "/admin/tracks",
  },
  {
    text: "gigs",
    path: "/admin/gigs",
  },
  {
    text: "news",
    path: "/admin/news",
  },
  {
    text: "videos",
    path: "/admin/videos",
  },

  {
    text: "bands",
    path: "/admin/bands",
  },
  {
    text: "config",
    children: [
      {
        text: "users",
        path: "/admin/users",
      },
      {
        text: "layouts",
        path: "/admin/layouts",
      },
      {
        text: "config",
        path: "/admin/config",
      },
      {
        text: "routes",
        path: "/admin/routes",
      },
      {
        text: "social-networks",
        path: "/admin/social-networks",
      },
      {
        text: "documents",
        path: "/admin/documents",
      },
      {
        text: "tags",
        path: "/admin/tags",
      },
      {
        text: "imports",
        path: "/admin/imports"
      }
    ],
  },
];
