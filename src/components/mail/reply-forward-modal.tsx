"use client";
import { useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ComposeAddressOption } from "@/components/mail/compose-modal";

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
  const editor = useEditor({ extensions: [StarterKit], content: buildQuotedContent(parentMessage) });
  const canSend = (mode !== "forward" || additionalTo.trim().length > 0) && addressId.length > 0 && !sending;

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
    <div role="dialog" aria-label={TITLES[mode]} className="flex flex-col gap-2 p-4">
      <select aria-label="From" value={addressId} onChange={(e) => setAddressId(e.target.value)}>
        {addresses.map((a) => (
          <option key={a.id} value={a.id}>{a.label}</option>
        ))}
      </select>
      {mode === "forward" && (
        <Input aria-label="To" value={additionalTo} onChange={(e) => setAdditionalTo(e.target.value)} placeholder="To" />
      )}
      <EditorContent editor={editor} />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button disabled={!canSend} onClick={() => void handleSend()}>
          {sending ? "Sending…" : "Send"}
        </Button>
        <Button variant="outline" onClick={onClose} disabled={sending}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
