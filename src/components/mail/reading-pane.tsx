"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { allowRemoteImages } from "@/lib/mail/sanitize";

export interface ReadingPaneProps {
  html: string;
  hasBlockedImages: boolean;
}

export function ReadingPane({ html, hasBlockedImages }: ReadingPaneProps) {
  const [imagesLoaded, setImagesLoaded] = useState(false);
  const displayHtml = imagesLoaded ? allowRemoteImages(html) : html;

  return (
    <div className="flex flex-col gap-2 p-4">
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
        className="h-full w-full border-0"
      />
    </div>
  );
}
