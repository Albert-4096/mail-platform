"use client";
import { useRef, useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { X, Paperclip, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { useModalKeys } from "@/hooks/use-modal-keys";

const MAX_ATTACHMENTS_BYTES = 40 * 1024 * 1024;
// The server (src/actions/send-message.ts) enforces the cap against the
// base64-encoded attachment size, which is ~4/3 the size of the raw file
// bytes. Scale the raw-byte threshold down by that inflation factor so the
// client never green-lights a selection the server would then reject.
const RAW_LIMIT = Math.floor((MAX_ATTACHMENTS_BYTES * 3) / 4);

// Field rows of the compose card: label on the left, borderless field on the right.
export const ROW = "flex h-12 shrink-0 items-center gap-3 border-b border-border px-5 text-sm text-muted-foreground";
export const FIELD = "h-9 w-full min-w-0 flex-1 border-0 bg-transparent px-0 text-sm text-foreground outline-none focus-visible:ring-0 dark:bg-transparent";
export const EDITOR =
  "min-h-[200px] flex-1 px-5 py-4 text-sm leading-relaxed [&_.ProseMirror]:min-h-[180px] [&_.ProseMirror]:outline-none [&_.ProseMirror_p]:my-2 [&_blockquote]:my-3 [&_blockquote]:border-l-2 [&_blockquote]:border-spark [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground";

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
  canSend?: boolean;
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

export function ComposeModal({ onSend, onClose, addresses: allAddresses }: ComposeModalProps) {
  const addresses = allAddresses.filter((a) => a.canSend !== false);
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [addressId, setAddressId] = useState(
    () => addresses.find((a) => a.isDefault)?.id ?? addresses[0]?.id ?? "",
  );
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [bodyTyped, setBodyTyped] = useState(false);
  const subjectRef = useRef<HTMLInputElement>(null);
  const editor = useEditor({ extensions: [StarterKit], content: "", onUpdate: () => setBodyTyped(true) });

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
  const { onKeyDownCapture, discardArmed } = useModalKeys({
    dirty: Boolean(to.trim() || subject.trim() || files.length || bodyTyped),
    canSend,
    onSend: () => void handleSend(),
    onClose,
  });

  return (
    <div className="fixed inset-0 z-50 flex animate-in items-end justify-end bg-[rgb(1_10_9/0.55)] fade-in-0 duration-150 supports-backdrop-filter:backdrop-blur-[5px] sm:p-6">
      <div
        role="dialog"
        aria-label="Compose message"
        onKeyDownCapture={onKeyDownCapture}
        className="flex h-[92dvh] w-full animate-in flex-col overflow-hidden rounded-t-2xl border border-border bg-card slide-in-from-bottom-4 fade-in-0 shadow-[0_25px_80px_rgb(0_0_0/0.35)] duration-200 sm:h-[min(600px,calc(100dvh-48px))] sm:max-w-[540px] sm:rounded-2xl"
      >
        <div className="flex h-13 shrink-0 items-center justify-between bg-muted pr-3 pl-5">
          <h2 className="font-heading text-sm font-semibold">New message</h2>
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
          <label className={ROW}>
            <span className="w-14 shrink-0">To</span>
            <input
              autoFocus
              value={to}
              onChange={(e) => setTo(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), subjectRef.current?.focus())}
              className={FIELD}
            />
          </label>
          <label className={ROW}>
            <span className="w-14 shrink-0">Subject</span>
            <input
              ref={subjectRef}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), editor?.commands.focus())}
              className={FIELD}
            />
          </label>
          <div className={EDITOR}>
            <EditorContent editor={editor} className="max-w-none" />
          </div>
          {files.length > 0 && (
            <ul className="flex flex-col gap-1.5 px-5 pb-3">
              {files.map((file, index) => (
                <li
                  key={`${file.name}-${index}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/50 py-1 pr-1 pl-3 text-sm"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Paperclip className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate" title={file.name}>{file.name}</span>
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    <span className="text-xs text-muted-foreground">{formatFileSize(file.size)}</span>
                    <Button
                      variant="ghost"
                      size="icon-sm"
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
          {error && <p role="alert" className="px-5 pb-3 text-sm text-destructive">{error}</p>}
          {discardArmed && <p role="status" className="px-5 pb-3 text-sm text-muted-foreground">Press Esc again to discard this message.</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2 border-t border-border px-4 py-3">
          <label
            title="Attach files"
            className="grid size-9 cursor-pointer place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <Paperclip className="size-4" />
            <input
              aria-label="Attach files"
              type="file"
              multiple
              className="hidden"
              onChange={(e) => handleFiles(e.target.files)}
            />
          </label>
          <Button variant="ghost" className="ml-auto" onClick={onClose} disabled={sending}>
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
