"use client";
import { useState } from "react";
import { ArrowRight, ImageOff, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { allowRemoteImages } from "@/lib/mail/sanitize";
import { formatThreadDate } from "@/lib/mail/date";
import { parseMailbox } from "@/lib/mail/display";
import { SenderAvatar } from "@/components/mail/thread-list";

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
  createdAt: string;
  snippet?: string;
}

export interface ReadingPaneProps {
  messages: ReadingPaneMessage[];
  subject?: string;
}

function fileKind(filename: string): string {
  const ext = filename.split(".").pop();
  return ext && ext !== filename ? ext.slice(0, 4).toUpperCase() : "FILE";
}

// A readable default for plain mail; a message's own styles still win.
const FRAME_BASE_STYLE =
  '<base target="_blank">' +
  "<style>body{margin:18px 20px;font:15px/1.6 system-ui,-apple-system,'Segoe UI',sans-serif;color:#1d2b28;word-wrap:break-word}img{max-width:100%;height:auto}</style>";

function MessageBlock({ message, last }: { message: ReadingPaneMessage; last: boolean }) {
  const [imagesLoaded, setImagesLoaded] = useState(false);
  // Older messages of a thread start folded to one line, as in most mail clients.
  const [expanded, setExpanded] = useState(last || !message.snippet);
  const hasBlockedImages = message.html.includes("data-blocked-src");
  const displayHtml = FRAME_BASE_STYLE + (imagesLoaded ? allowRemoteImages(message.html) : message.html);
  const from = parseMailbox(message.fromAddress);

  if (!expanded) {
    return (
      <section className="border-b border-border py-3">
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="grid w-full grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-3 rounded-lg text-left"
        >
          <SenderAvatar address={message.fromAddress} size="lg" />
          <span className="min-w-0">
            <strong className="block truncate text-sm font-semibold text-foreground">{from.name}</strong>
            <span className="block truncate text-[13px] text-muted-foreground">{message.snippet}</span>
          </span>
          <time className="shrink-0 text-xs text-muted-foreground">{formatThreadDate(message.createdAt)}</time>
        </button>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4 border-b border-border py-6 last:border-b-0">
      <div className="grid grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-3">
        <SenderAvatar address={message.fromAddress} size="lg" />
        <div className="min-w-0">
          <p className="truncate text-sm">
            <strong className="font-semibold text-foreground">{from.name}</strong>
            {from.name !== from.email && <span className="ml-1.5 text-muted-foreground">{from.email}</span>}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            to <span className="text-primary">{message.toAddresses.join(", ")}</span>
          </p>
        </div>
        <time className="shrink-0 text-xs text-muted-foreground">{formatThreadDate(message.createdAt)}</time>
      </div>
      {hasBlockedImages && !imagesLoaded && (
        <div className="flex items-center gap-3 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
          <ImageOff className="size-4 shrink-0" />
          <span className="flex-1">Remote images are hidden to protect your privacy.</span>
          <Button variant="outline" size="sm" onClick={() => setImagesLoaded(true)}>
            Load images
          </Button>
        </div>
      )}
      <iframe
        title="message-body"
        data-testid="message-frame"
        // No scripts and no same-origin access: links may only open a new tab.
        sandbox="allow-popups allow-popups-to-escape-sandbox"
        srcDoc={displayHtml}
        className={`w-full rounded-lg border border-border bg-white ${last ? "h-[min(68vh,44rem)]" : "h-80"}`}
      />
      {message.attachments.length > 0 && (
        <ul className="grid gap-2 sm:grid-cols-2">
          {message.attachments.map((a) => (
            <li key={a.id}>
              <a
                href={`/api/attachments/${a.id}`}
                className="group grid grid-cols-[38px_minmax(0,1fr)_28px] items-center gap-3 rounded-xl border border-border bg-card/60 p-2.5 transition-colors hover:bg-muted"
              >
                <span aria-hidden className="grid h-9 place-items-center rounded-lg bg-[#cc746b]/12 text-[10px] font-bold text-[#b5574d] dark:text-[#e0968e]">
                  {fileKind(a.filename)}
                </span>
                <span className="truncate text-sm font-medium text-foreground">{a.filename}</span>
                <span aria-hidden className="grid size-7 place-items-center rounded-md border border-border text-muted-foreground group-hover:text-foreground">
                  <ArrowRight className="size-3.5" />
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ReadingPane({ messages, subject }: ReadingPaneProps) {
  if (messages.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-muted-foreground">
        <span className="grid size-14 place-items-center rounded-full border border-border text-primary">
          <Mail className="size-6" />
        </span>
        <p className="text-sm">Pick a conversation to read it here.</p>
      </div>
    );
  }

  return (
    <article className="mx-auto w-full max-w-3xl px-5 pt-8 pb-6 md:px-10">
      {subject !== undefined && (
        <header>
          <p className="w-fit rounded-md bg-accent px-2 py-1 text-[11px] font-bold tracking-wider text-primary uppercase">
            {messages.length === 1 ? "1 message" : `${messages.length} messages`}
          </p>
          <h2 className="mt-3 font-heading text-2xl leading-tight font-semibold tracking-tight text-balance md:text-[28px]">
            {subject || "(no subject)"}
          </h2>
        </header>
      )}
      <div>
        {messages.map((m, i) => (
          <MessageBlock key={m.id} message={m} last={i === messages.length - 1} />
        ))}
      </div>
    </article>
  );
}
