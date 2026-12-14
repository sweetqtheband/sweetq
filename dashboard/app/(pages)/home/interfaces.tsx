import type { HomeConfig, HomeSocial } from "./data";

interface HeaderComponentProps {
  i18n: any;
  config: HomeConfig;
  socials: HomeSocial[];
}
interface HomeComponentProps {
  i18n: any;
}
export type { HeaderComponentProps, HomeComponentProps };
