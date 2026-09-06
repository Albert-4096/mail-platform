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

export interface ComposeSendInput {
  to: string;
  subject: string;
  bodyHtml: string;
  bodyText: string;
  attachments: File[];
}

export interface ComposeModalProps {
  onSend: (input: ComposeSendInput) => Promise<void>;
}

export function ComposeModal({ onSend }: ComposeModalProps) {
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const editor = useEditor({ extensions: [StarterKit], content: "" });

  function handleFiles(selected: FileList | null) {
    const list = selected ? Array.from(selected) : [];
    setFiles(list);
    const total = list.reduce((sum, f) => sum + f.size, 0);
    setError(total > RAW_LIMIT ? "Attachments exceed the 40MB combined limit." : null);
  }

  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  const canSend = to.trim().length > 0 && totalBytes <= RAW_LIMIT;

  return (
    <div role="dialog" aria-label="Compose message" className="flex flex-col gap-2 p-4">
      <Input aria-label="To" value={to} onChange={(e) => setTo(e.target.value)} placeholder="To" />
      <Input aria-label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" />
      <EditorContent editor={editor} />
      <label className="text-sm">
        Attach files
        <input aria-label="Attach files" type="file" multiple onChange={(e) => handleFiles(e.target.files)} />
      </label>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button
        disabled={!canSend}
        onClick={() =>
          onSend({
            to,
            subject,
            bodyHtml: editor?.getHTML() ?? "",
            bodyText: editor?.getText() ?? "",
            attachments: files,
          })
        }
      >
        Send
      </Button>
    </div>
  );
}
