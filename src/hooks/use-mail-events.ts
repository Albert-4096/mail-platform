"use client";
import { useEffect } from "react";

export interface MailEvent {
  type: "new-message";
  threadId: string;
  messageId: string;
}

export function useMailEvents(onEvent: (event: MailEvent) => void) {
  useEffect(() => {
    const source = new EventSource("/api/events");
    source.onmessage = (e) => {
      onEvent(JSON.parse(e.data) as MailEvent);
    };
    return () => source.close();
  }, [onEvent]);
}
