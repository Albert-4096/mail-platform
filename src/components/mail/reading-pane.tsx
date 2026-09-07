"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { allowRemoteImages } from "@/lib/mail/sanitize";

export interface ReadingPaneAttachment {
  id: string;
  filename: string;
}

export interface ReadingPaneMessage {
  id: string;
  html: string;
  attachments: ReadingPaneAttachment[];
}

export interface ReadingPaneProps {
  messages: ReadingPaneMessage[];
}

function MessageBlock({ message }: { message: ReadingPaneMessage }) {
  const [imagesLoaded, setImagesLoaded] = useState(false);
  const hasBlockedImages = message.html.includes("data-blocked-src");
  const displayHtml = imagesLoaded ? allowRemoteImages(message.html) : message.html;

  return (
    <div className="flex flex-col gap-2 border-b p-4">
      {hasBlockedImages && !imagesLoaded && (
        <Button variant="outline" onClick={() => setImagesLoaded(true)}>
          Load images
        </Button>
      )}
      <iframe
        title="message-body"
        data-testid="message-frame"
        sandbox=""
        srcDoc={displayHtml}
        className="h-96 w-full border-0"
      />
      {message.attachments.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm">
          {message.attachments.map((a) => (
            <li key={a.id}>
              <a href={`/api/attachments/${a.id}`} className="underline">
                {a.filename}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ReadingPane({ messages }: ReadingPaneProps) {
  return (
    <div className="flex flex-1 flex-col overflow-y-auto">
      {messages.map((m) => (
        <MessageBlock key={m.id} message={m} />
      ))}
    </div>
  );
}
