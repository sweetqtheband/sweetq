"use client";

import { useEffect, useRef, useState } from "react";

type EventHandler = (data: any) => void;

export function useEventBus(channel: string) {
  const [isConnected, setIsConnected] = useState(false); // Estado de conexión
  const eventHandlers = useRef<Record<string, EventHandler>>({}); // Manejadores de eventos por nombre

  const on = (handler: EventHandler) => {
    eventHandlers.current[channel] = handler;
  };

  const off = () => {
    delete eventHandlers.current[channel];
  };

  useEffect(() => {
    let eventSource: EventSource | null = null;
    let retryTimeout: ReturnType<typeof setTimeout> | null = null;
    let active = true;

    const connect = () => {
      eventSource?.close();
      const source = new EventSource("/api/events");
      eventSource = source;
      source.onopen = () => {
        if (!active) return;
        setIsConnected(true);
        console.log("Connected to EventSource");
      };
      source.onerror = (err) => {
        if (!active) return;
        console.log("EventSource error:", err);
        setIsConnected(false);
        source.close();
        if (active) {
          if (retryTimeout) clearTimeout(retryTimeout);
          retryTimeout = setTimeout(() => {
            console.log("Retrying connection...");
            connect();
          }, 3000);
        }
      };
      source.onmessage = (event) => {
        if (!active) return;
        try {
          const { eventType: eventName, data } = JSON.parse(event.data);
          if (eventHandlers.current[eventName]) {
            eventHandlers.current[eventName](data);
          }
        } catch (error) {
          console.error("Failed to parse event:", event.data);
        }
      };
    };

    connect();
    return () => {
      active = false;
      eventSource?.close();
      if (retryTimeout) clearTimeout(retryTimeout);
    };
  }, []);

  return { on, off, isConnected };
}
