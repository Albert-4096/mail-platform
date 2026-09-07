"use client";
import { useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const MAX_ATTACHMENTS_BYTES = 40 * 1024 * 1024;
// The server (src/actions/send-message.ts) enforces the cap against the
// base64-encoded attachment size, which is ~4/3 the size of the raw file
// bytes. Scale the raw-byte threshold down by that inflation factor so the
// client never green-lights a selection the server would then reject.
const RAW_LIMIT = Math.floor((MAX_ATTACHMENTS_BYTES * 3) / 4);

export interface ComposeAddressOption {
  id: string;
  label: string;
  isDefault?: boolean;
}

export interface ComposeSendInput {
  addressId: string;
  to: string;
  subject: string;
  bodyHtml: string;
  bodyText: string;
  attachments: File[];
}

export interface ComposeModalProps {
  onSend: (input: ComposeSendInput) => Promise<void>;
  onClose: () => void;
  addresses: ComposeAddressOption[];
}

export function ComposeModal({ onSend, onClose, addresses }: ComposeModalProps) {
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [addressId, setAddressId] = useState(
    () => addresses.find((a) => a.isDefault)?.id ?? addresses[0]?.id ?? "",
  );
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const editor = useEditor({ extensions: [StarterKit], content: "" });

  function handleFiles(selected: FileList | null) {
    const list = selected ? Array.from(selected) : [];
    setFiles(list);
    const total = list.reduce((sum, f) => sum + f.size, 0);
    setError(total > RAW_LIMIT ? "Attachments exceed the 40MB combined limit." : null);
  }

  async function handleSend() {
    setSending(true);
    setError(null);
    try {
      await onSend({
        addressId,
        to,
        subject,
        bodyHtml: editor?.getHTML() ?? "",
        bodyText: editor?.getText() ?? "",
        attachments: files,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send message.");
    } finally {
      setSending(false);
    }
  }

  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  const canSend = to.trim().length > 0 && addressId.length > 0 && totalBytes <= RAW_LIMIT && !sending;

  return (
    <div role="dialog" aria-label="Compose message" className="flex flex-col gap-2 p-4">
      <select aria-label="From" value={addressId} onChange={(e) => setAddressId(e.target.value)}>
        {addresses.map((a) => (
          <option key={a.id} value={a.id}>{a.label}</option>
        ))}
      </select>
      <Input aria-label="To" value={to} onChange={(e) => setTo(e.target.value)} placeholder="To" />
      <Input aria-label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" />
      <EditorContent editor={editor} />
      <label className="text-sm">
        Attach files
        <input aria-label="Attach files" type="file" multiple onChange={(e) => handleFiles(e.target.files)} />
      </label>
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
