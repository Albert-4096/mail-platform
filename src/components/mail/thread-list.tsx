"use client";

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
}

export function ThreadList({ threads, activeThreadId, onSelectThread }: ThreadListProps) {
  return (
    <ul aria-label="Threads" className="flex flex-col divide-y overflow-y-auto">
      {threads.map((thread) => (
        <li
          key={thread.id}
          className={`cursor-pointer p-3 ${thread.isUnread ? "font-semibold" : ""} ${thread.id === activeThreadId ? "bg-muted" : ""}`}
        >
          <button className="w-full text-left" onClick={() => onSelectThread(thread.id)}>
            <div>{thread.subject}</div>
            <div className="truncate text-sm text-muted-foreground">{thread.snippet}</div>
          </button>
        </li>
      ))}
    </ul>
  );
}
