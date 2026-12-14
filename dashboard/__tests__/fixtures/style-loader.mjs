const imageModule = new URL("./mock-next-image.mjs", import.meta.url).href;
const linkModule = new URL("./mock-next-link.mjs", import.meta.url).href;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "next/image") {
    return { url: imageModule, shortCircuit: true };
  }
  if (specifier === "next/link") {
    return { url: linkModule, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url === imageModule) {
    return {
      format: "module",
      source: 'import React from "react"; export default function Image({ src, alt, className, onClick, width, height }) { return React.createElement("img", { src, alt, className, onClick, width, height }); }',
      shortCircuit: true,
    };
  }
  if (url === linkModule) {
    return {
      format: "module",
      source: 'import React from "react"; export default React.forwardRef(function Link({ href, children, ...props }, ref) { return React.createElement("a", { ...props, href, ref }, children); });',
      shortCircuit: true,
    };
  }
  if (/\.(?:css|scss)$/.test(new URL(url).pathname)) {
    return { format: "module", source: "export default {};", shortCircuit: true };
  }
  return nextLoad(url, context);
}
