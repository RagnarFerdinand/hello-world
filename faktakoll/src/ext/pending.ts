import { LIMITS, PENDING_KEY } from '../core/limits';
import { PendingRequestSchema, validate } from '../core/schema';
import type { PendingRequest } from '../core/types';

/**
 * Överlämning av markerad text från service workern till panelen.
 *
 * Texten läggs i chrome.storage.session, som bara finns i minnet, aldrig
 * skrivs till disk och inte är åtkomlig för webbsidor eller content scripts.
 * Panelen raderar posten när den hämtas, och service workern raderar den
 * själv om ingen panel har hämtat den inom tidsgränsen.
 */
export type StoredPending = PendingRequest;
export type PendingTarget = StoredPending['target'];

export async function storePending(
  selection: string,
  target: PendingTarget,
  windowId: number | null,
  now: number = Date.now(),
): Promise<StoredPending> {
  const pending: StoredPending = {
    id: globalThis.crypto.randomUUID(),
    text: selection.slice(0, LIMITS.maxStoredSelectionChars),
    originalLength: selection.length,
    createdAt: now,
    target,
    windowId,
  };
  await chrome.storage.session.set({ [PENDING_KEY]: pending });
  return pending;
}

export async function clearPending(): Promise<void> {
  await chrome.storage.session.remove(PENDING_KEY);
}

/** Raderar posten bara om den fortfarande är den angivna – en nyare får ligga kvar. */
export async function clearPendingIfId(id: string): Promise<void> {
  const stored = await chrome.storage.session.get(PENDING_KEY);
  const raw: unknown = stored[PENDING_KEY];
  if (typeof raw === 'object' && raw !== null && (raw as { id?: unknown }).id === id) await clearPending();
}

/** Raderar en post som är ogiltig eller äldre än tidsgränsen. Körs när service workern startar. */
export async function clearStalePending(now: number = Date.now()): Promise<void> {
  const stored = await chrome.storage.session.get(PENDING_KEY);
  const raw: unknown = stored[PENDING_KEY];
  if (raw === undefined) return;
  const pending = validate(PendingRequestSchema, raw);
  if (!pending || now - pending.createdAt > LIMITS.pendingMaxAgeMs || pending.createdAt > now + 5000) {
    await clearPending();
  }
}

/**
 * Hämtar och raderar en väntande markering om den är avsedd för den här vyn.
 * För gamla eller ogiltiga poster raderas utan att användas.
 */
export async function takePending(
  view: PendingTarget,
  ownWindowId: number | null,
  now: number = Date.now(),
): Promise<StoredPending | null> {
  const stored = await chrome.storage.session.get(PENDING_KEY);
  const raw: unknown = stored[PENDING_KEY];
  if (raw === undefined) return null;
  const pending = validate(PendingRequestSchema, raw);
  if (!pending || now - pending.createdAt > LIMITS.pendingMaxAgeMs || pending.createdAt > now + 5000) {
    await clearPending();
    return null;
  }
  if (pending.target !== view) return null;
  if (
    view === 'sidepanel' &&
    pending.windowId !== null &&
    ownWindowId !== null &&
    pending.windowId !== ownWindowId
  ) {
    return null;
  }
  // Radera bara den post som lästes: en nyare markering kan ha hunnit komma.
  await clearPendingIfId(pending.id);
  return pending;
}
