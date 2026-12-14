"use client";

import { getClasses } from "@/app/utils";
import "./panel.scss";
import { useContext, useEffect, useRef, useState } from "react";
import { WindowContext } from "@/app/context";
import { Close } from "@carbon/react/icons";
import { renderItem } from "@/app/renderItem";
import { Tooltip } from "@carbon/react";
import { useMounted } from "@/app/hooks/mounted";

export default function PanelComponent({
  children,
  forceClose = false,
  onClose = () => true,
  className = "",
  from = "right",
  overlay = true,
  actionLabel = "",
  actionIcon = null,
  translations = {},
  onAction = () => true,
}: Readonly<{
  children: React.ReactNode | null;
  forceClose: boolean;
  onClose: Function;
  className?: string;
  from?: string;
  overlay?: boolean;
  actionLabel?: string;
  actionIcon?: string | null;
  translations?: Record<string, any>;
  onAction?: Function;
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
  const icon = typeof actionIcon === "string" ? renderItem({ type: actionIcon }) : null;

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

  const classes =
    className +
    " " +
    getClasses({
      panel: true,
      open: mounted && isOpen,
      [from]: true,
      "no-overlay": !overlay,
      resizing: isResizing,
    });

  const onActionHandler = (e: any) => {
    onAction();
  };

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
      {overlay && actionLabel ? <div className="panel-overlay"></div> : null}
      <div className="panel-wrapper" style={{ overscrollBehavior: "contain" }}>
        {icon && (
          <div className="action" onClick={onActionHandler}>
            <Tooltip label={actionLabel} align="bottom" autoAlign>
              {icon}
            </Tooltip>
          </div>
        )}
        <div className="close" onClick={onCloseHandler}>
          <Tooltip label={translations.close} align="bottom" autoAlign>
            <Close size={32}></Close>
          </Tooltip>
        </div>
        <div className="panel-content">{children}</div>
      </div>
    </div>
  );
}
