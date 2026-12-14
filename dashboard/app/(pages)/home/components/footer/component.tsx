import Image from "next/image";
import type { HomeSocial } from "../../data";
import { safeUrl } from "../../links";

export default function FooterComponent({ socials, email, title }: { socials: HomeSocial[]; email?: string; title: string }) {
  return (
    <footer className="sq-contact" aria-label={title}>
      {socials.filter((social) => social.placement === "contact" || social.placement === "both").map((social) => {
        const link = safeUrl(social.link);
        return link && <a key={social.id} href={link} target="_blank" rel="noopener noreferrer" aria-label={social.name} title={social.name}>
          {social.logo ? <Image unoptimized width={26} height={30} className="sq-contact-logo" src={social.logo} alt="" /> : social.name}
        </a>;
      })}
      {email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && <a href={`mailto:${email}`} aria-label="Email" title="Email"><span className="sq-contact-icon icon-mail" aria-hidden="true" /></a>}
    </footer>
  );
}
