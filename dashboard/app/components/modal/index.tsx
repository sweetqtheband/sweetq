"use client";

import { getClasses } from "@/app/utils";
import "./modal.scss";
import { useContext, useEffect, useRef, useState } from "react";
import { WindowContext } from "@/app/context";
import { useMounted } from "@/app/hooks/mounted";

export default function ModalComponent({
  children,
  forceClose = false,
  onClose = () => true,
}: Readonly<{
  children: React.ReactNode | null;
  forceClose?: boolean;
  onClose?: Function;
}>) {
  const windowState = useContext(WindowContext);
  const mounted = useMounted();
  const [isOpen, setIsOpen] = useState(false);
  const [previous, setPrevious] = useState<{ children: React.ReactNode | null; forceClose: boolean }>({
    children: null,
    forceClose: false,
  });
  if (previous.children !== children || previous.forceClose !== forceClose) {
    setPrevious({ children, forceClose });
    if (forceClose && previous.forceClose !== forceClose) setIsOpen(false);
    else if (previous.children !== children) setIsOpen(!!children);
  }
  const isResizing = windowState?.resizing ?? false;
  const animatedRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (forceClose) {
      const element = animatedRef.current;

      const handleAnimationEnd = () => {
        onClose();
        if (element) {
          element.removeEventListener("transitionend", handleAnimationEnd);
        }
      };

      if (element) {
        element.addEventListener("transitionend", handleAnimationEnd);
      }
      return () => element?.removeEventListener("transitionend", handleAnimationEnd);
    }
  }, [forceClose, onClose]);

  const classes = getClasses({
    panel: true,
    open: mounted && isOpen,
    resizing: isResizing,
  });

  const onCloseHandler = (e: any) => {
    const element = animatedRef.current;

    const handleAnimationEnd = () => {
      onClose();
      if (element) {
        element.removeEventListener("transitionend", handleAnimationEnd);
      }
    };

    if (element) {
      element.addEventListener("transitionend", handleAnimationEnd);
    }
    setIsOpen(false);
  };

  return (
    <div className={classes} ref={animatedRef}>
      <div className="modal-overlay"></div>
      <div className="modal-wrapper">
        <div className="modal-content">{children}</div>
      </div>
    </div>
  );
}
