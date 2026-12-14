import { HeaderComponentProps } from "@/app/(pages)/home/interfaces";
import { safeUrl } from "../../../links";
import Image from "next/image";

export default async function SocialNetworksModule(props: Readonly<HeaderComponentProps>) {
  return (
      <div className="sq-platforms-icons">
        {props.socials.map((item) => {
          const link = safeUrl(item.link);
          if (!link) return null;
          return (
            <a
              key={item.id}
              title={item.name}
              className="sq-button"
              target="_blank"
              rel="noopener noreferrer"
              href={link}
            >
              {item.logo ? <Image unoptimized width={100} height={38} className="sq-social-logo" src={item.logo} alt={item.name} /> : item.name}
            </a>
          );
        })}
      </div>
  );
}
