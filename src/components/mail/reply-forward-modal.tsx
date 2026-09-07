"use client";
import { useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type ReplyForwardMode = "reply" | "reply-all" | "forward";

export interface ReplyForwardSendInput {
  additionalTo?: string;
  bodyHtml: string;
  bodyText: string;
}

export interface ReplyForwardModalProps {
  mode: ReplyForwardMode;
  onSend: (input: ReplyForwardSendInput) => Promise<void>;
  onClose: () => void;
}

const TITLES: Record<ReplyForwardMode, string> = {
  reply: "Reply",
  "reply-all": "Reply All",
  forward: "Forward",
};

export function ReplyForwardModal({ mode, onSend, onClose }: ReplyForwardModalProps) {
  const [additionalTo, setAdditionalTo] = useState("");
  const editor = useEditor({ extensions: [StarterKit], content: "" });
  const canSend = mode !== "forward" || additionalTo.trim().length > 0;

  return (
    <div role="dialog" aria-label={TITLES[mode]} className="flex flex-col gap-2 p-4">
      {mode === "forward" && (
        <Input aria-label="To" value={additionalTo} onChange={(e) => setAdditionalTo(e.target.value)} placeholder="To" />
      )}
      <EditorContent editor={editor} />
      <div className="flex gap-2">
        <Button
          disabled={!canSend}
          onClick={async () => {
            await onSend({
              additionalTo: mode === "forward" ? additionalTo : undefined,
              bodyHtml: editor?.getHTML() ?? "",
              bodyText: editor?.getText() ?? "",
            });
          }}
        >
          Send
        </Button>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
