import { EventEmitter } from "node:events";

export interface MailEvent {
  type: "new-message";
  userId: string;
  threadId: string;
  messageId: string;
}

export const mailEvents = new EventEmitter();
mailEvents.setMaxListeners(50);

export function publishEvent(event: MailEvent): void {
  mailEvents.emit("event", event);
}
