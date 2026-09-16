"use client";
import { cn } from "cn";
import { Inbox } from "lucide-react";
import { formatThreadDate } from "@/lib/mail/date";

export interface ThreadListItem {
  id: string;
  subject: string;
  snippet: string;
  isUnread: boolean;
  lastMessageAt: string;
}

export interface ThreadListProps {
  threads: ThreadListItem[];
  activeThreadId: string | null;
  onSelectThread: (threadId: string) => void;
  title?: string;
  loading?: boolean;
}

export function ThreadList({ threads, activeThreadId, onSelectThread, title, loading = false }: ThreadListProps) {
  const unreadCount = threads.filter((t) => t.isUnread).length;

  return (
    <div className="flex h-full w-[22rem] shrink-0 flex-col overflow-y-auto border-r bg-card">
      {title && (
        <div className="border-b p-4">
          <h1 className="text-xl font-semibold">{title}</h1>
          <p className="text-sm text-muted-foreground">
            {threads.length} messages, {unreadCount} unread
          </p>
        </div>
      )}
      {loading ? (
        <ul aria-hidden className="flex flex-col gap-0.5 p-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <li key={i} className="mx-1 flex flex-col gap-2 rounded-lg p-3">
              <div className="h-3.5 w-3/4 animate-pulse rounded bg-muted" />
              <div className="h-3 w-1/2 animate-pulse rounded bg-muted/70" />
            </li>
          ))}
        </ul>
      ) : threads.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-muted-foreground">
          <Inbox className="size-8" />
          <p className="text-sm">No messages here</p>
        </div>
      ) : (
        <ul aria-label="Threads" className="flex flex-col gap-0.5 overflow-y-auto p-2">
          {threads.map((thread) => (
            <li
              key={thread.id}
              className={cn(
                "mx-1 cursor-pointer rounded-lg p-3 transition-colors",
                thread.isUnread ? "font-semibold" : "",
                thread.id === activeThreadId ? "bg-muted" : "hover:bg-muted/60",
              )}
            >
              <button className="flex w-full items-center gap-3 text-left" onClick={() => onSelectThread(thread.id)}>
                {thread.isUnread && <span className="size-2 shrink-0 rounded-full bg-primary" />}
                <div className="min-w-0 flex-1">
                  <div className="truncate">{thread.subject}</div>
                  <div className="truncate text-sm font-normal text-muted-foreground">{thread.snippet}</div>
                </div>
                <div className="shrink-0 text-xs text-muted-foreground">
                  {formatThreadDate(thread.lastMessageAt)}
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
