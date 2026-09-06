export function assertLabelMutable(label: { isSystem: boolean }): void {
  if (label.isSystem) {
    throw new Error("system_label_immutable");
  }
}

export const SYSTEM_LABEL_NAMES = ["Inbox", "Sent", "Archive", "Trash"] as const;
