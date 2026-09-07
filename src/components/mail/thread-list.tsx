"use client";
import { cn } from "cn";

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
}

export function ThreadList({ threads, activeThreadId, onSelectThread, title }: ThreadListProps) {
  const unreadCount = threads.filter((t) => t.isUnread).length;

  return (
    <div className="flex h-full flex-col overflow-y-auto border-r bg-card">
      {title && (
        <div className="border-b p-4">
          <h1 className="text-xl font-semibold">{title}</h1>
          <p className="text-sm text-muted-foreground">
            {threads.length} messages · {unreadCount} unread
          </p>
        </div>
      )}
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
                {new Date(thread.lastMessageAt).toLocaleDateString()}
              </div>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
