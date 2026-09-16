"use client";
import { useCallback, useEffect, useState } from "react";
import { Sidebar, type SidebarLabel } from "@/components/mail/sidebar";
import { ThreadList, type ThreadListItem } from "@/components/mail/thread-list";
import { ReadingPane } from "@/components/mail/reading-pane";
import { ComposeModal, type ComposeAddressOption } from "@/components/mail/compose-modal";
import { ReplyForwardModal, type ReplyForwardMode } from "@/components/mail/reply-forward-modal";
import { Button } from "@/components/ui/button";
import { useMailEvents } from "@/hooks/use-mail-events";
import { sendMessage } from "@/actions/send-message";
import { createLabel } from "@/actions/labels";
import { replyOrForward } from "@/actions/reply-or-forward";
import {
  getAddresses,
  getLabels,
  getThreadsForLabel,
  getThreadWithMessages,
  type ThreadMessageDetail,
} from "@/actions/mail-queries";
import { encodeAttachment } from "@/lib/mail/attachments";

export default function MailPage() {
  const [labels, setLabels] = useState<SidebarLabel[]>([]);
  const [activeLabelId, setActiveLabelId] = useState<string>("");
  const [threads, setThreads] = useState<ThreadListItem[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [activeThreadMessages, setActiveThreadMessages] = useState<ThreadMessageDetail[]>([]);
  const [addresses, setAddresses] = useState<ComposeAddressOption[]>([]);
  const [composing, setComposing] = useState(false);
  const [replyForwardMode, setReplyForwardMode] = useState<ReplyForwardMode | null>(null);
  const [addressFilter, setAddressFilter] = useState("all");
  const [loadingThreads, setLoadingThreads] = useState(true);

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
        result.map((a) => ({ id: a.id, label: `${a.localPart}@${a.hostname}`, isDefault: a.isDefault })),
      );
    });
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

  function handleSelectAddressFilter(filter: string) {
    setAddressFilter(filter);
    if (activeLabelId) void refreshThreads(activeLabelId, filter);
  }

  async function handleSelectThread(threadId: string) {
    setActiveThreadId(threadId);
    await refreshActiveThread(threadId);
  }

  async function handleCreateLabel(name: string) {
    await createLabel({ name });
    await refreshLabels();
  }

  const lastMessage = activeThreadMessages.at(-1);
  const primaryAddress = addresses.find((a) => a.isDefault) ?? addresses[0];
  const activeLabel = labels.find((l) => l.id === activeLabelId);
  const activeThread = threads.find((t) => t.id === activeThreadId);

  return (
    <>
      <Sidebar
        labels={labels}
        activeLabelId={activeLabelId}
        onSelectLabel={(labelId) => {
          setActiveLabelId(labelId);
          void refreshThreads(labelId, addressFilter);
        }}
        onCompose={() => setComposing(true)}
        onCreateLabel={(name) => void handleCreateLabel(name)}
        accountLabel={primaryAddress?.label}
        addresses={addresses}
        addressFilter={addressFilter}
        onSelectAddressFilter={handleSelectAddressFilter}
      />
      <ThreadList
        threads={threads}
        activeThreadId={activeThreadId}
        onSelectThread={handleSelectThread}
        title={activeLabel?.name}
        loading={loadingThreads}
      />
      <div className="flex flex-1 flex-col">
        <div className="flex items-center justify-between gap-4 border-b p-3">
          <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
            {activeThread?.subject}
          </h2>
          <div className="flex shrink-0 gap-2">
            <Button variant="outline" disabled={!lastMessage} onClick={() => setReplyForwardMode("reply")}>
              Reply
            </Button>
            <Button variant="outline" disabled={!lastMessage} onClick={() => setReplyForwardMode("reply-all")}>
              Reply All
            </Button>
            <Button variant="outline" disabled={!lastMessage} onClick={() => setReplyForwardMode("forward")}>
              Forward
            </Button>
          </div>
        </div>
        <ReadingPane
          messages={activeThreadMessages.map((m) => ({
            id: m.id,
            html: m.bodyHtml,
            attachments: m.attachments,
            fromAddress: m.fromAddress,
            toAddresses: m.toAddresses,
            createdAt: m.createdAt,
          }))}
        />
      </div>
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
          addresses={addresses}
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
