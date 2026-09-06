"use client";
import { useCallback, useEffect, useState } from "react";
import { Sidebar, type SidebarLabel } from "@/components/mail/sidebar";
import { ThreadList, type ThreadListItem } from "@/components/mail/thread-list";
import { ReadingPane } from "@/components/mail/reading-pane";
import { ComposeModal, type ComposeAddressOption } from "@/components/mail/compose-modal";
import { useMailEvents } from "@/hooks/use-mail-events";
import { sendMessage } from "@/actions/send-message";
import { createLabel } from "@/actions/labels";
import { getAddresses, getLabels, getThreadsForLabel, getThreadWithMessages } from "@/actions/mail-queries";

export default function MailPage() {
  const [labels, setLabels] = useState<SidebarLabel[]>([]);
  const [activeLabelId, setActiveLabelId] = useState<string>("");
  const [threads, setThreads] = useState<ThreadListItem[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [activeMessageHtml, setActiveMessageHtml] = useState<string>("");
  const [addresses, setAddresses] = useState<ComposeAddressOption[]>([]);
  const [composing, setComposing] = useState(false);

  const refreshThreads = useCallback(async (labelId: string) => {
    const result = await getThreadsForLabel(labelId);
    setThreads(result);
  }, []);

  const refreshLabels = useCallback(async () => {
    const result = await getLabels();
    setLabels(result);
    return result;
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
        void refreshThreads(inbox.id);
      }
    });
  }, [refreshLabels, refreshThreads]);

  useMailEvents(
    useCallback(() => {
      if (activeLabelId) void refreshThreads(activeLabelId);
    }, [activeLabelId, refreshThreads]),
  );

  async function handleSelectThread(threadId: string) {
    setActiveThreadId(threadId);
    const thread = await getThreadWithMessages(threadId);
    setActiveMessageHtml(thread.messages.at(-1)?.bodyHtml ?? "");
  }

  async function handleCreateLabel(name: string) {
    await createLabel({ name });
    await refreshLabels();
  }

  return (
    <>
      <Sidebar
        labels={labels}
        activeLabelId={activeLabelId}
        onSelectLabel={(labelId) => {
          setActiveLabelId(labelId);
          void refreshThreads(labelId);
        }}
        onCompose={() => setComposing(true)}
        onCreateLabel={(name) => void handleCreateLabel(name)}
      />
      <ThreadList threads={threads} activeThreadId={activeThreadId} onSelectThread={handleSelectThread} />
      <ReadingPane html={activeMessageHtml} hasBlockedImages={activeMessageHtml.includes("data-blocked-src")} />
      {composing && (
        <ComposeModal
          addresses={addresses}
          onSend={async (input) => {
            await sendMessage({
              addressId: input.addressId,
              to: input.to,
              subject: input.subject,
              bodyHtml: input.bodyHtml,
              bodyText: input.bodyText,
              // Known gap (parked, out of scope for this task): ComposeModal collects
              // File[] attachments for future support, but no client-side File -> base64
              // encoding exists yet, so attachments aren't actually sent yet. Follow-up
              // once an attachment-encoding utility exists.
              attachments: [],
            });
            setComposing(false);
          }}
        />
      )}
    </>
  );
}
