"use client";

import { useEffect, useRef, useState } from "react";

export default function MediaDialog({
  src,
  title,
  closeLabel,
  children,
  kind = "embed",
  variant = "video",
}: {
  src: string;
  title: string;
  closeLabel: string;
  children: React.ReactNode;
  kind?: "embed" | "video";
  variant?: "video" | "map";
}) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (open) {
      dialog.current?.showModal();
      dialog.current?.querySelector("button")?.focus();
    }
  }, [open]);

  const media = kind === "video" ? (
    <video aria-label={title} src={src} controls autoPlay playsInline />
  ) : (
    <iframe title={title} src={src} allow="autoplay; encrypted-media; fullscreen" />
  );

  return (
    <>
      <button type="button" className="sq-media-trigger" onClick={() => setOpen(true)}>
        {children}
      </button>
      {open && (
        <dialog
          ref={dialog}
          className={`sq-dialog${variant === "video" ? " sq-dialog--video" : ""}`}
          onClose={() => setOpen(false)}
          onClick={(event) => {
            if (variant === "video" && event.target === event.currentTarget) dialog.current?.close();
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") setOpen(false);
          }}
        >
          <button type="button" className="sq-dialog-close" onClick={() => dialog.current?.close()}>
            {variant === "video" ? (
              <>
                <span className="visually-hidden">{closeLabel}</span>
                <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 5l14 14M19 5L5 19" /></svg>
              </>
            ) : closeLabel}
          </button>
          {variant === "video" ? <div className="sq-dialog-video">{media}</div> : media}
        </dialog>
      )}
    </>
  );
}
