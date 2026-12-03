"use client";
import { useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { X, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { useModalKeys } from "@/hooks/use-modal-keys";
import { ROW, FIELD, EDITOR, type ComposeAddressOption } from "@/components/mail/compose-modal";

export type ReplyForwardMode = "reply" | "reply-all" | "forward";

export interface ReplyForwardParentMessage {
  fromAddress: string;
  createdAt: string;
  bodyHtml: string;
}

export interface ReplyForwardSendInput {
  addressId: string;
  additionalTo?: string;
  bodyHtml: string;
  bodyText: string;
}

export interface ReplyForwardModalProps {
  mode: ReplyForwardMode;
  parentMessage: ReplyForwardParentMessage;
  addresses: ComposeAddressOption[];
  onSend: (input: ReplyForwardSendInput) => Promise<void>;
  onClose: () => void;
}

const TITLES: Record<ReplyForwardMode, string> = {
  reply: "Reply",
  "reply-all": "Reply All",
  forward: "Forward",
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Quotes the immediate parent message beneath the new content, standard
// mail-client convention. Reuses the parent's already-sanitized, already-stored
// bodyHtml (sanitized at ingest time, or authored by the trusted admin at send
// time) — never introduces a new unsanitized-HTML path. fromAddress is raw
// header text and is escaped before being embedded in the quote line.
function buildQuotedContent(parent: ReplyForwardParentMessage): string {
  const when = new Date(parent.createdAt).toLocaleString();
  return (
    `<p></p><blockquote><p>On ${when}, ${escapeHtml(parent.fromAddress)} wrote:</p>` +
    `${parent.bodyHtml}</blockquote>`
  );
}

export function ReplyForwardModal({ mode, parentMessage, addresses, onSend, onClose }: ReplyForwardModalProps) {
  const [additionalTo, setAdditionalTo] = useState("");
  const [addressId, setAddressId] = useState(
    () => addresses.find((a) => a.isDefault)?.id ?? addresses[0]?.id ?? "",
  );
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [bodyTyped, setBodyTyped] = useState(false);
  const editor = useEditor({
    extensions: [StarterKit],
    content: buildQuotedContent(parentMessage),
    // Reply starts in the empty line above the quote, ready to type.
    autofocus: mode === "forward" ? false : "start",
    onUpdate: () => setBodyTyped(true),
  });
  const canSend = (mode !== "forward" || additionalTo.trim().length > 0) && addressId.length > 0 && !sending;

  const { onKeyDownCapture, discardArmed } = useModalKeys({
    dirty: Boolean(additionalTo.trim() || bodyTyped),
    canSend,
    onSend: () => void handleSend(),
    onClose,
  });

  async function handleSend() {
    setSending(true);
    setError(null);
    try {
      await onSend({
        addressId,
        additionalTo: mode === "forward" ? additionalTo : undefined,
        bodyHtml: editor?.getHTML() ?? "",
        bodyText: editor?.getText() ?? "",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send message.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex animate-in items-end justify-end bg-[rgb(1_10_9/0.55)] fade-in-0 duration-150 supports-backdrop-filter:backdrop-blur-[5px] sm:p-6">
      <div
        role="dialog"
        aria-label={TITLES[mode]}
        onKeyDownCapture={onKeyDownCapture}
        className="flex h-[92dvh] w-full animate-in flex-col overflow-hidden rounded-t-2xl border border-border bg-card slide-in-from-bottom-4 fade-in-0 shadow-[0_25px_80px_rgb(0_0_0/0.35)] duration-200 sm:h-[min(600px,calc(100dvh-48px))] sm:max-w-[540px] sm:rounded-2xl"
      >
        <div className="flex h-13 shrink-0 items-center justify-between bg-muted pr-3 pl-5">
          <h2 className="font-heading text-sm font-semibold">{TITLES[mode]}</h2>
          <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
            <X />
          </Button>
        </div>
        <div className="flex flex-1 flex-col overflow-y-auto">
          <div className={ROW}>
            <span className="w-14 shrink-0">From</span>
            <div className="flex-1">
              <Select aria-label="From" value={addressId} onChange={(e) => setAddressId(e.target.value)} className={`${FIELD} pr-8`}>
                {addresses.map((a) => (
                  <option key={a.id} value={a.id}>{a.label}</option>
                ))}
              </Select>
            </div>
          </div>
          {mode === "forward" && (
            <label className={ROW}>
              <span className="w-14 shrink-0">To</span>
              <input
                autoFocus
                value={additionalTo}
                onChange={(e) => setAdditionalTo(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), editor?.commands.focus("start"))}
                className={FIELD}
              />
            </label>
          )}
          <div className={EDITOR}>
            <EditorContent editor={editor} className="max-w-none" />
          </div>
          {error && <p role="alert" className="px-5 pb-3 text-sm text-destructive">{error}</p>}
          {discardArmed && <p role="status" className="px-5 pb-3 text-sm text-muted-foreground">Press Esc again to discard this reply.</p>}
        </div>
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border px-4 py-3">
          <Button variant="ghost" onClick={onClose} disabled={sending}>
            Cancel
          </Button>
          <Button
            disabled={!canSend}
            onClick={() => void handleSend()}
            className="h-9 min-w-24 bg-spark px-4 font-semibold text-spark-foreground hover:bg-spark/85"
          >
            {sending ? "Sending…" : "Send"}
            <Send />
            <kbd className="hidden text-[10px] font-normal opacity-60 sm:inline">Ctrl ↵</kbd>
          </Button>
        </div>
      </div>
    </div>
  );
}
