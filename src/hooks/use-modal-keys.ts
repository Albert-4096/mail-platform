"use client";
import { useState, type KeyboardEvent } from "react";

// Keys shared by the Compose and Reply/Forward cards:
// Ctrl/Cmd+Enter sends. Esc closes, but a card with unsent text needs a
// second Esc, so one stray key press never throws a message away.
// Handled in the capture phase so the editor never sees these keys
// (its own Mod-Enter would insert a line break first).
export function useModalKeys({ dirty, canSend, onSend, onClose }: {
  dirty: boolean;
  canSend: boolean;
  onSend: () => void;
  onClose: () => void;
}) {
  const [discardArmed, setDiscardArmed] = useState(false);

  function onKeyDownCapture(e: KeyboardEvent) {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      e.stopPropagation();
      if (canSend) onSend();
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (!dirty || discardArmed) onClose();
      else setDiscardArmed(true);
      return;
    }
    if (discardArmed) setDiscardArmed(false);
  }

  return { onKeyDownCapture, discardArmed };
}
