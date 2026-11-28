// Held in memory, not in the address, so a crafted link cannot make the app say anything.
const messages = new Map<string, string>();

export function flash(listId: string, message: string): void {
  messages.set(listId, message);
}

export function takeFlash(listId: string): string | null {
  const message = messages.get(listId) ?? null;
  messages.delete(listId);
  return message;
}
