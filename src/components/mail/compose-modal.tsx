"use client";
import { useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { X, Paperclip } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

const MAX_ATTACHMENTS_BYTES = 40 * 1024 * 1024;
// The server (src/actions/send-message.ts) enforces the cap against the
// base64-encoded attachment size, which is ~4/3 the size of the raw file
// bytes. Scale the raw-byte threshold down by that inflation factor so the
// client never green-lights a selection the server would then reject.
const RAW_LIMIT = Math.floor((MAX_ATTACHMENTS_BYTES * 3) / 4);

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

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

  function removeFile(index: number) {
    setFiles((prev) => {
      const next = prev.filter((_, i) => i !== index);
      const total = next.reduce((sum, f) => sum + f.size, 0);
      setError(total > RAW_LIMIT ? "Attachments exceed the 40MB combined limit." : null);
      return next;
    });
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
    <div className="fixed inset-0 z-50 flex animate-in items-center justify-center bg-black/40 fade-in-0 duration-150 supports-backdrop-filter:backdrop-blur-xs p-4">
      <div
        role="dialog"
        aria-label="Compose message"
        className="flex max-h-[90vh] w-full max-w-lg animate-in flex-col rounded-2xl border border-border bg-card fade-in-0 zoom-in-95 shadow-xl duration-150"
      >
        <div className="flex items-center justify-between border-b p-4">
          <h2 className="text-sm font-semibold">New message</h2>
          <Button variant="ghost" size="icon-sm" onClick={onClose}>
            <X />
          </Button>
        </div>
        <div className="overflow-y-auto p-5 space-y-3">
          <Select aria-label="From" value={addressId} onChange={(e) => setAddressId(e.target.value)} className="h-10">
            {addresses.map((a) => (
              <option key={a.id} value={a.id}>{a.label}</option>
            ))}
          </Select>
          <Input aria-label="To" value={to} onChange={(e) => setTo(e.target.value)} placeholder="To" />
          <Input aria-label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" />
          <div className="min-h-[160px] rounded-lg border border-input bg-background p-3 text-sm focus-within:ring-2 focus-within:ring-ring">
            <EditorContent editor={editor} className="prose prose-sm max-w-none focus:outline-none" />
          </div>
          <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
            <Paperclip className="size-4" />
            Attach files
            <input
              aria-label="Attach files"
              type="file"
              multiple
              className="hidden"
              onChange={(e) => handleFiles(e.target.files)}
            />
          </label>
          {files.length > 0 && (
            <ul className="flex flex-col gap-1">
              {files.map((file, index) => (
                <li
                  key={`${file.name}-${index}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-input bg-background px-3 py-1.5 text-sm"
                >
                  <span className="truncate" title={file.name}>{file.name}</span>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-xs text-muted-foreground">{formatFileSize(file.size)}</span>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Remove ${file.name}`}
                      onClick={() => removeFile(index)}
                    >
                      <X />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t p-4">
          <Button variant="outline" onClick={onClose} disabled={sending}>
            Cancel
          </Button>
          <Button disabled={!canSend} onClick={() => void handleSend()}>
            {sending ? "Sending…" : "Send"}
          </Button>
        </div>
      </div>
    </div>
  );
}
