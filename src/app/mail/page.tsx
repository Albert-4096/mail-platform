"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "cn";
import { Archive, ArrowLeft, Forward, Menu, Reply, ReplyAll, Search, Trash2 } from "lucide-react";
import { Sidebar, type SidebarLabel } from "@/components/mail/sidebar";
import { ThreadList, type ThreadListItem, type ThreadMoveTarget } from "@/components/mail/thread-list";
import { ReadingPane } from "@/components/mail/reading-pane";
import { ShortcutsDialog } from "@/components/mail/shortcuts-dialog";
import { ComposeModal, type ComposeAddressOption } from "@/components/mail/compose-modal";
import { ReplyForwardModal, type ReplyForwardMode } from "@/components/mail/reply-forward-modal";
import { Button } from "@/components/ui/button";
import { useMailEvents } from "@/hooks/use-mail-events";
import { sendMessage } from "@/actions/send-message";
import { createLabel } from "@/actions/labels";
import { replyOrForward } from "@/actions/reply-or-forward";
import { getMe } from "@/actions/people";
import { markThreadRead, moveThread } from "@/actions/thread-actions";
import {
  getAddresses,
  getLabels,
  getThreadsForLabel,
  getThreadWithMessages,
  type ThreadMessageDetail,
} from "@/actions/mail-queries";
import { encodeAttachment } from "@/lib/mail/attachments";
import { parseMailbox } from "@/lib/mail/display";

function greeting(date: Date): string {
  const hour = date.getHours();
  if (hour < 5) return "Good night";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

export default function MailPage() {
  const [labels, setLabels] = useState<SidebarLabel[]>([]);
  const [activeLabelId, setActiveLabelId] = useState<string>("");
  const [threads, setThreads] = useState<ThreadListItem[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [activeThreadMessages, setActiveThreadMessages] = useState<ThreadMessageDetail[]>([]);
  const [addresses, setAddresses] = useState<(ComposeAddressOption & { displayName: string })[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [composing, setComposing] = useState(false);
  const [replyForwardMode, setReplyForwardMode] = useState<ReplyForwardMode | null>(null);
  const [addressFilter, setAddressFilter] = useState("all");
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [search, setSearch] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const refreshThreads = useCallback(async (labelId: string, filter: string) => {
    setLoadingThreads(true);
    const addressFilterInput =
      filter === "all" ? undefined
      : filter === "unassigned" ? { type: "unassigned" as const }
      : { type: "address" as const, addressId: filter };
    const result = await getThreadsForLabel({ labelId, addressFilter: addressFilterInput });
    setThreads(result);
    setLoadingThreads(false);
  }, []);

  const refreshLabels = useCallback(async () => {
    const result = await getLabels();
    setLabels(result);
    return result;
  }, []);

  const refreshActiveThread = useCallback(async (threadId: string) => {
    const thread = await getThreadWithMessages({ threadId });
    setActiveThreadMessages(thread.messages);
  }, []);

  useEffect(() => {
    getAddresses().then((result) => {
      setAddresses(
        result.map((a) => ({
          id: a.id,
          label: `${a.localPart}@${a.hostname}`,
          isDefault: a.isDefault,
          canSend: a.canSend,
          displayName: a.displayName,
        })),
      );
    });
    void getMe().then((me) => setIsAdmin(me.isAdmin));
  }, []);

  // A tapped notification opens /mail?thread=<id>.
  useEffect(() => {
    const threadId = new URLSearchParams(window.location.search).get("thread");
    if (!threadId) return;
    window.history.replaceState(null, "", "/mail");
    getThreadWithMessages({ threadId }).then((thread) => {
      setActiveThreadId(threadId);
      setActiveThreadMessages(thread.messages);
      return markThreadRead({ threadId });
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    refreshLabels().then((result) => {
      const inbox = result.find((l) => l.name === "Inbox");
      if (inbox) {
        setActiveLabelId(inbox.id);
        void refreshThreads(inbox.id, "all");
      }
    });
  }, [refreshLabels, refreshThreads]);

  useMailEvents(
    useCallback(() => {
      if (activeLabelId) void refreshThreads(activeLabelId, addressFilter);
    }, [activeLabelId, addressFilter, refreshThreads]),
  );

  function closeThread() {
    setActiveThreadId(null);
    setActiveThreadMessages([]);
  }

  function handleSelectLabel(labelId: string) {
    setActiveLabelId(labelId);
    setSidebarOpen(false);
    closeThread();
    void refreshThreads(labelId, addressFilter);
  }

  function handleSelectAddressFilter(filter: string) {
    setAddressFilter(filter);
    setSidebarOpen(false);
    if (activeLabelId) void refreshThreads(activeLabelId, filter);
  }

  async function handleSelectThread(threadId: string) {
    setActiveThreadId(threadId);
    await refreshActiveThread(threadId);
    if (threads.find((t) => t.id === threadId)?.isUnread) {
      setThreads((prev) => prev.map((t) => (t.id === threadId ? { ...t, isUnread: false } : t)));
      await markThreadRead({ threadId });
    }
  }

  async function handleMoveThread(threadId: string, to: ThreadMoveTarget) {
    setThreads((prev) => prev.filter((t) => t.id !== threadId));
    if (threadId === activeThreadId) closeThread();
    await moveThread({ threadId, fromLabelId: activeLabelId, to });
  }

  async function handleCreateLabel(name: string) {
    await createLabel({ name });
    await refreshLabels();
  }

  const lastMessage = activeThreadMessages.at(-1);
  const primaryAddress = addresses.find((a) => a.isDefault) ?? addresses[0];
  // A reply comes from the address the message arrived at, when it can still send.
  const recipients = [...(lastMessage?.toAddresses ?? []), ...(lastMessage?.ccAddresses ?? []), lastMessage?.fromAddress ?? ""]
    .map((raw) => parseMailbox(raw).email.toLowerCase());
  const sendable = addresses.filter((a) => a.canSend !== false);
  const arrivedAt = sendable.find((a) => recipients.includes(a.label.toLowerCase()));
  const replyAddresses = arrivedAt ? sendable.map((a) => ({ ...a, isDefault: a === arrivedAt })) : sendable;
  const activeLabel = labels.find((l) => l.id === activeLabelId);
  const activeThread = threads.find((t) => t.id === activeThreadId);
  const moveTargets = (["Archive", "Trash"] as const).filter((t) => t !== activeLabel?.name);

  const visibleThreads = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return threads.filter((t) =>
      (!unreadOnly || t.isUnread)
      && (!needle || `${t.correspondent ?? ""} ${t.subject} ${t.snippet}`.toLowerCase().includes(needle)));
  }, [threads, search, unreadOnly]);
  const unreadCount = threads.filter((t) => t.isUnread).length;

  // Keyboard shortcuts for the list and the reader. Modals handle their own
  // keys (Esc, Ctrl+Enter), so this stays off while one is open.
  const modalOpen = composing || replyForwardMode !== null;
  useEffect(() => {
    function threadButtons() {
      return [...document.querySelectorAll<HTMLButtonElement>('[aria-label="Threads"] li > button')];
    }
    function moveFocus(step: 1 | -1) {
      const buttons = threadButtons();
      if (buttons.length === 0) return;
      let index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (index === -1) index = visibleThreads.findIndex((t) => t.id === activeThreadId);
      const next = buttons[Math.min(Math.max(index + step, 0), buttons.length - 1)];
      next?.focus();
      next?.scrollIntoView({ block: "nearest" });
    }
    function onKey(e: KeyboardEvent) {
      if (modalOpen || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      const key = e.key;
      const handled = (() => {
        if (key === "Escape") {
          if (showShortcuts) setShowShortcuts(false);
          else if (sidebarOpen) setSidebarOpen(false);
          else if (activeThreadId) {
            const id = activeThreadId;
            closeThread();
            requestAnimationFrame(() => threadButtons()[visibleThreads.findIndex((t) => t.id === id)]?.focus());
          } else return false;
          return true;
        }
        if (key === "?") return setShowShortcuts((v) => !v), true;
        if (showShortcuts) return false;
        if (key === "c") return setComposing(true), true;
        if (key === "/") return searchRef.current?.focus(), true;
        if (key === "j" || key === "ArrowDown") return moveFocus(1), true;
        if (key === "k" || key === "ArrowUp") return moveFocus(-1), true;
        if (key === "Enter" || key === "o") {
          // A focused row is a button, so the browser already opens it on Enter.
          const focused = document.activeElement;
          if (key === "Enter" && focused instanceof HTMLButtonElement) return false;
          const buttons = threadButtons();
          const target = buttons.includes(focused as HTMLButtonElement) ? focused as HTMLButtonElement : buttons[0];
          target?.click();
          return Boolean(target);
        }
        if (!lastMessage) return false;
        if (key === "r") return setReplyForwardMode("reply"), true;
        if (key === "a") return setReplyForwardMode("reply-all"), true;
        if (key === "f") return setReplyForwardMode("forward"), true;
        if (key === "e" && moveTargets.includes("Archive")) return void handleMoveThread(activeThreadId!, "Archive"), true;
        if ((key === "#" || key === "Delete") && moveTargets.includes("Trash")) {
          return void handleMoveThread(activeThreadId!, "Trash"), true;
        }
        return false;
      })();
      if (handled) e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const now = new Date();
  const isInbox = activeLabel?.name === "Inbox";
  const firstName = primaryAddress?.displayName.split(" ")[0];
  const replyName = lastMessage ? parseMailbox(lastMessage.fromAddress).name : "";

  return (
    <>
      <Sidebar
        labels={labels}
        activeLabelId={activeLabelId}
        onSelectLabel={handleSelectLabel}
        onCompose={() => {
          setSidebarOpen(false);
          setComposing(true);
        }}
        onCreateLabel={(name) => void handleCreateLabel(name)}
        accountLabel={primaryAddress?.label}
        accountName={primaryAddress?.displayName}
        addresses={addresses}
        addressFilter={addressFilter}
        onSelectAddressFilter={handleSelectAddressFilter}
        showUnassigned={isAdmin}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onShowShortcuts={() => setShowShortcuts(true)}
      />

      <section
        aria-label="Conversations"
        className="flex h-full min-w-0 flex-1 flex-col overflow-y-auto border-r border-border bg-card/70 backdrop-blur-xl lg:max-w-[30rem] lg:flex-none lg:basis-[42%]"
      >
        <header className="sticky top-0 z-10 flex h-16 shrink-0 items-center gap-2.5 border-b border-border bg-card/85 px-4 backdrop-blur-lg md:h-[72px] md:px-7">
          <Button
            variant="ghost"
            size="icon-lg"
            aria-label="Open menu"
            className="md:hidden"
            onClick={() => setSidebarOpen(true)}
          >
            <Menu />
          </Button>
          <label className="flex h-10 flex-1 items-center gap-2.5 rounded-xl bg-muted px-3 text-muted-foreground focus-within:ring-2 focus-within:ring-ring/40">
            <Search className="size-4 shrink-0" />
            <input
              ref={searchRef}
              type="search"
              aria-label="Search mail"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && (setSearch(""), e.currentTarget.blur())}
              placeholder="Search this folder…"
              className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />
            <kbd className="hidden rounded border border-current px-1.5 text-[10px] opacity-50 md:inline">/</kbd>
          </label>
        </header>

        <div className="flex items-start justify-between gap-4 px-5 pt-7 pb-5 md:px-8">
          <div className="min-w-0">
            <p className="mb-1.5 text-[11px] font-bold tracking-[0.13em] text-primary uppercase">
              {isInbox ? now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }) : "Folder"}
            </p>
            <h1 className="truncate font-heading text-2xl leading-tight font-semibold tracking-tight">
              {isInbox ? `${greeting(now)}${firstName ? `, ${firstName}` : ""}.` : activeLabel?.name}
            </h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {loadingThreads ? "Loading…"
                : unreadCount > 0 ? `${unreadCount} unread of ${threads.length} conversations`
                : threads.length > 0 ? `All ${threads.length} conversations read`
                : "No conversations yet"}
            </p>
          </div>
          <span aria-hidden className="relative mt-1 hidden size-12 shrink-0 place-items-center rounded-full border border-border text-primary sm:grid">
            <span className="absolute top-0.5 right-1 size-1.5 rounded-full bg-spark shadow-[0_0_8px_var(--spark)]" />
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
              <path d="m12 3 1.2 4.1a5.4 5.4 0 0 0 3.7 3.7L21 12l-4.1 1.2a5.4 5.4 0 0 0-3.7 3.7L12 21l-1.2-4.1a5.4 5.4 0 0 0-3.7-3.7L3 12l4.1-1.2a5.4 5.4 0 0 0 3.7-3.7Z" />
            </svg>
          </span>
        </div>

        <div role="tablist" aria-label="Show" className="mx-4 mb-1 flex h-10 gap-5 border-b border-border px-1 md:mx-6">
          {([["All", false], ["Unread", true]] as const).map(([name, value]) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={unreadOnly === value}
              onClick={() => setUnreadOnly(value)}
              className={cn(
                "relative px-0.5 text-[13px] transition-colors",
                unreadOnly === value
                  ? "font-semibold text-foreground after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded after:bg-primary"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {name}
              {value && unreadCount > 0 && <span className="ml-1.5 text-xs text-primary">{unreadCount}</span>}
            </button>
          ))}
        </div>

        <ThreadList
          threads={visibleThreads}
          activeThreadId={activeThreadId}
          onSelectThread={(id) => void handleSelectThread(id)}
          onMoveThread={(id, to) => void handleMoveThread(id, to)}
          moveTargets={moveTargets}
          loading={loadingThreads}
          searching={search.trim().length > 0 || unreadOnly}
          showOwnAddress={addressFilter === "all" && addresses.length > 1}
        />
      </section>

      <section
        aria-label="Message"
        className={cn(
          "fixed inset-0 z-20 h-full min-w-0 flex-1 flex-col overflow-y-auto bg-background lg:static lg:z-auto lg:flex",
          "lg:bg-[radial-gradient(circle_at_100%_0%,rgb(22_82_77/0.11),transparent_28%)]",
          activeThreadId ? "flex" : "hidden",
        )}
      >
        <div className="sticky top-0 z-10 flex h-16 shrink-0 items-center justify-between gap-2 border-b border-border bg-background/85 px-3 backdrop-blur-lg md:h-[72px] md:px-6">
          <div className="flex items-center gap-0.5">
            <Button variant="ghost" size="icon-lg" aria-label="Back to list" className="lg:hidden" onClick={closeThread}>
              <ArrowLeft />
            </Button>
            {moveTargets.map((target) => (
              <Button
                key={target}
                variant="ghost"
                size="icon-lg"
                aria-label={target === "Trash" ? "Delete" : "Archive"}
                title={target === "Trash" ? "Delete" : "Archive"}
                disabled={!activeThreadId}
                onClick={() => activeThreadId && void handleMoveThread(activeThreadId, target)}
              >
                {target === "Trash" ? <Trash2 /> : <Archive />}
              </Button>
            ))}
          </div>
          <div className="flex items-center gap-0.5">
            <Button variant="ghost" aria-label="Reply" disabled={!lastMessage} onClick={() => setReplyForwardMode("reply")}>
              <Reply /><span className="hidden xl:inline">Reply</span>
            </Button>
            <Button variant="ghost" aria-label="Reply All" disabled={!lastMessage} onClick={() => setReplyForwardMode("reply-all")}>
              <ReplyAll /><span className="hidden xl:inline">Reply all</span>
            </Button>
            <Button variant="ghost" aria-label="Forward" disabled={!lastMessage} onClick={() => setReplyForwardMode("forward")}>
              <Forward /><span className="hidden xl:inline">Forward</span>
            </Button>
          </div>
        </div>
        <ReadingPane
          subject={activeThread?.subject ?? activeThreadMessages[0]?.subject}
          messages={activeThreadMessages.map((m) => ({
            id: m.id,
            html: m.bodyHtml,
            attachments: m.attachments,
            fromAddress: m.fromAddress,
            toAddresses: m.toAddresses,
            createdAt: m.createdAt,
            snippet: m.bodyText.slice(0, 200),
          }))}
        />
        {lastMessage && (
          <div className="mx-auto w-full max-w-3xl px-5 pb-16 md:px-10">
            <Button variant="outline" size="lg" onClick={() => setReplyForwardMode("reply")}>
              <Reply /> Reply to {replyName}
            </Button>
          </div>
        )}
      </section>

      {showShortcuts && <ShortcutsDialog onClose={() => setShowShortcuts(false)} />}
      {composing && (
        <ComposeModal
          addresses={addresses}
          onClose={() => setComposing(false)}
          onSend={async (input) => {
            const attachments = await Promise.all(input.attachments.map(encodeAttachment));
            await sendMessage({
              addressId: input.addressId,
              to: input.to,
              subject: input.subject,
              bodyHtml: input.bodyHtml,
              bodyText: input.bodyText,
              attachments,
            });
            setComposing(false);
          }}
        />
      )}
      {replyForwardMode && lastMessage && (
        <ReplyForwardModal
          mode={replyForwardMode}
          addresses={replyAddresses}
          parentMessage={{
            fromAddress: lastMessage.fromAddress,
            createdAt: lastMessage.createdAt,
            bodyHtml: lastMessage.bodyHtml,
          }}
          onClose={() => setReplyForwardMode(null)}
          onSend={async (input) => {
            await replyOrForward({
              parentMessageId: lastMessage.id,
              mode: replyForwardMode,
              addressId: input.addressId,
              additionalTo: input.additionalTo,
              bodyHtml: input.bodyHtml,
              bodyText: input.bodyText,
            });
            setReplyForwardMode(null);
            if (activeThreadId) await refreshActiveThread(activeThreadId);
          }}
        />
      )}
    </>
  );
}
