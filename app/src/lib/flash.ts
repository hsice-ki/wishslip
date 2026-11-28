/** A status message. `keep` stays until dismissed: an error, or something to read or copy. */
export type Note = { text: string; keep?: boolean };

/** Shows a message, or clears it with null. */
export type Say = (text: string | null, keep?: boolean) => void;

// Held in memory, not in the address, so a crafted link cannot make the app say anything.
const messages = new Map<string, Note>();

export function flash(listId: string, text: string, keep?: boolean): void {
  messages.set(listId, { text, keep });
}

export function takeFlash(listId: string): Note | null {
  const note = messages.get(listId) ?? null;
  messages.delete(listId);
  return note;
}
