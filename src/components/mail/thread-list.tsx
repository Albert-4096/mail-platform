"use client";
import { cn } from "cn";
import { Archive, Inbox, SearchX, Trash2 } from "lucide-react";
import { formatThreadDate } from "@/lib/mail/date";
import { avatarHue, initials, parseMailbox } from "@/lib/mail/display";

export interface ThreadListItem {
  id: string;
  subject: string;
  snippet: string;
  isUnread: boolean;
  lastMessageAt: string;
  correspondent?: string;
  ownAddress?: string;
  messageCount?: number;
}

export type ThreadMoveTarget = "Archive" | "Trash";

export interface ThreadListProps {
  threads: ThreadListItem[];
  activeThreadId: string | null;
  onSelectThread: (threadId: string) => void;
  onMoveThread?: (threadId: string, to: ThreadMoveTarget) => void;
  moveTargets?: ThreadMoveTarget[];
  loading?: boolean;
  searching?: boolean;
  showOwnAddress?: boolean;
}

export function SenderAvatar({ address, size = "md" }: { address: string; size?: "md" | "lg" }) {
  const { name, email } = parseMailbox(address);
  return (
    <span
      aria-hidden
      style={{ "--hue": avatarHue(email) } as React.CSSProperties}
      className={cn(
        "grid shrink-0 place-items-center border font-semibold",
        "border-[hsl(var(--hue)_45%_50%/0.32)] bg-[hsl(var(--hue)_45%_55%/0.14)] text-[hsl(var(--hue)_40%_35%)] dark:text-[hsl(var(--hue)_55%_75%)]",
        size === "lg" ? "size-10 rounded-[13px] text-xs" : "size-9 rounded-[11px] text-[11px]",
      )}
    >
      {initials(name)}
    </span>
  );
}

const MOVE_ICONS = { Archive, Trash: Trash2 } as const;

export function ThreadList({
  threads, activeThreadId, onSelectThread, onMoveThread, moveTargets = [], loading = false, searching = false, showOwnAddress = false,
}: ThreadListProps) {
  if (loading) {
    return (
      <ul aria-hidden className="flex flex-col gap-1 px-3.5 pt-1">
        {Array.from({ length: 7 }).map((_, i) => (
          <li key={i} className="flex gap-3 rounded-xl p-3.5">
            <div className="size-9 shrink-0 animate-pulse rounded-[11px] bg-muted" />
            <div className="flex flex-1 flex-col gap-2 pt-0.5">
              <div className="h-3 w-1/3 animate-pulse rounded bg-muted" />
              <div className="h-3.5 w-3/4 animate-pulse rounded bg-muted" />
              <div className="h-3 w-2/3 animate-pulse rounded bg-muted/70" />
            </div>
          </li>
        ))}
      </ul>
    );
  }

  if (threads.length === 0) {
    const Icon = searching ? SearchX : Inbox;
    return (
      <div className="flex flex-col items-center gap-2 px-6 py-20 text-center text-muted-foreground">
        <Icon className="size-7 opacity-60" />
        <p className="font-heading text-base font-semibold text-foreground">
          {searching ? "No messages found" : "Nothing here"}
        </p>
        <p className="text-sm">{searching ? "Try another word or another address." : "New mail will show up here."}</p>
      </div>
    );
  }

  return (
    <ul aria-label="Threads" className="flex flex-col px-3.5 pt-1 pb-10">
      {threads.map((thread) => {
        const who = parseMailbox(thread.correspondent || "");
        const active = thread.id === activeThreadId;
        return (
          <li
            key={thread.id}
            className={cn(
              "group relative rounded-xl border-b border-border transition-colors",
              thread.isUnread ? "font-semibold" : "",
              active ? "border-transparent bg-accent" : "hover:bg-muted/60",
            )}
          >
            <button
              type="button"
              className="grid w-full grid-cols-[36px_minmax(0,1fr)] gap-3 py-3.5 pr-3 pl-4 text-left"
              onClick={() => onSelectThread(thread.id)}
            >
              {thread.isUnread && (
                <span aria-label="Unread" className="absolute top-[22px] left-1.5 size-1.5 rounded-full bg-primary" />
              )}
              <SenderAvatar address={thread.correspondent || "?"} />
              <span className="min-w-0">
                <span className="flex items-center gap-2">
                  <span className={cn("truncate text-[13px]", thread.isUnread ? "font-bold" : "font-medium")}>
                    {who.name || "Unknown"}
                  </span>
                  {showOwnAddress && thread.ownAddress && (
                    <span className="max-w-32 shrink truncate rounded bg-accent/70 px-1.5 text-[11px] font-normal text-primary">
                      {parseMailbox(thread.ownAddress).email.split("@")[1]}
                    </span>
                  )}
                  {(thread.messageCount ?? 1) > 1 && (
                    <span className="shrink-0 rounded bg-accent px-1.5 text-[11px] font-medium text-primary">
                      {thread.messageCount}
                    </span>
                  )}
                  <time className="ml-auto shrink-0 text-xs font-normal text-muted-foreground">
                    {formatThreadDate(thread.lastMessageAt)}
                  </time>
                </span>
                <span className={cn("mt-1 block truncate text-sm", thread.isUnread ? "font-bold" : "font-medium")}>
                  {thread.subject || "(no subject)"}
                </span>
                <span className="mt-0.5 block truncate text-[13px] font-normal text-muted-foreground">{thread.snippet}</span>
              </span>
            </button>
            {onMoveThread && moveTargets.length > 0 && (
              <span className="absolute top-2.5 right-2 hidden gap-0.5 rounded-lg border border-border bg-card p-0.5 shadow-sm group-hover:flex group-focus-within:flex">
                {moveTargets.map((target) => {
                  const Icon = MOVE_ICONS[target];
                  return (
                    <button
                      key={target}
                      type="button"
                      aria-label={target === "Trash" ? "Delete" : "Archive"}
                      title={target === "Trash" ? "Delete" : "Archive"}
                      onClick={() => onMoveThread(thread.id, target)}
                      className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <Icon className="size-3.5" />
                    </button>
                  );
                })}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
