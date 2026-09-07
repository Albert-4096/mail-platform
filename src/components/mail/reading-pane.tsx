"use client";
import { useState } from "react";
import { Mail, Paperclip } from "lucide-react";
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
  fromAddress: string;
  toAddresses: string[];
}

export interface ReadingPaneProps {
  messages: ReadingPaneMessage[];
}

function MessageBlock({ message }: { message: ReadingPaneMessage }) {
  const [imagesLoaded, setImagesLoaded] = useState(false);
  const hasBlockedImages = message.html.includes("data-blocked-src");
  const displayHtml = imagesLoaded ? allowRemoteImages(message.html) : message.html;

  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-5 shadow-sm md:p-6">
      <div className="flex flex-col gap-0.5 text-sm text-muted-foreground">
        <p>
          <span className="font-medium text-foreground">From:</span> {message.fromAddress}
        </p>
        <p>
          <span className="font-medium text-foreground">To:</span> {message.toAddresses.join(", ")}
        </p>
      </div>
      {hasBlockedImages && !imagesLoaded && (
        <div>
          <Button variant="outline" size="sm" onClick={() => setImagesLoaded(true)}>
            Load images
          </Button>
        </div>
      )}
      <iframe
        title="message-body"
        data-testid="message-frame"
        sandbox=""
        srcDoc={displayHtml}
        className="h-96 w-full border-0 bg-white"
      />
      {message.attachments.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {message.attachments.map((a) => (
            <li key={a.id}>
              <a
                href={`/api/attachments/${a.id}`}
                className="inline-flex items-center gap-1.5 rounded-full border bg-muted px-3 py-1 text-sm text-foreground transition-colors hover:bg-muted/60"
              >
                <Paperclip className="size-3.5 text-muted-foreground" />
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
  if (messages.length === 0) {
    return (
      <div className="flex flex-1 flex-col overflow-y-auto">
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-muted-foreground">
          <Mail className="size-10" />
          <p className="text-sm">Select a message to read</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col overflow-y-auto">
      <div className="flex flex-col gap-3 p-4">
        {messages.map((m) => (
          <MessageBlock key={m.id} message={m} />
        ))}
      </div>
    </div>
  );
}
