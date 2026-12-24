import { onSignOut, requireToken } from '@/functionality/auth/session';
import {
  addContact as apiAddContact,
  findUser as apiFindUser,
  removeContact as apiRemoveContact,
  renameContact as apiRenameContact,
  listContacts,
} from '@/integrations/api';
import { type Contact, displayName, type PublicUser } from '@/models';
import type { UserId } from '@/types/id';

import { CACHE_TTL, dropCached, readCached, writeCached } from '../cache';

const CACHE = 'contacts-v2';

export type ContactsState = {
  status: 'loading' | 'ready' | 'error';
  contacts: Contact[];
  nextOffset: number | null;
  error: unknown;
};

type Stored = {
  contacts: Contact[];
  nextOffset: number | null;
};

let state: ContactsState = {
  status: 'loading',
  contacts: [],
  nextOffset: null,
  error: null,
};
let inFlight: Promise<void> | null = null;
const listeners = new Set<() => void>();

export const contactsState = (): ContactsState => state;

export const subscribeContacts = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

function emit(next: ContactsState): void {
  state = next;
  for (const listener of listeners) listener();
}

function persist(): void {
  writeCached(CACHE, { contacts: state.contacts, nextOffset: state.nextOffset } satisfies Stored);
}

function order(contacts: Contact[]): Contact[] {
  return [...contacts].sort(
    (left, right) =>
      displayName(left.name, left.username).localeCompare(
        displayName(right.name, right.username),
      ) || left.userId.localeCompare(right.userId),
  );
}

export function hydrateContacts(): void {
  const stored = readCached<Stored>(CACHE, CACHE_TTL.contacts);
  if (stored && Array.isArray(stored.value.contacts)) {
    emit({
      status: 'ready',
      contacts: stored.value.contacts,
      nextOffset: stored.value.nextOffset,
      error: null,
    });
  }
}

export function clearContacts(): void {
  emit({ status: 'loading', contacts: [], nextOffset: null, error: null });
  dropCached(CACHE);
}

export function contactById(userId: UserId): Contact | undefined {
  return state.contacts.find((contact) => contact.userId === userId);
}

export async function loadContacts(force = false): Promise<void> {
  if (inFlight) return inFlight;
  if (!force && readCached(CACHE, CACHE_TTL.contacts)?.fresh) return;
  inFlight = (async () => {
    try {
      const page = await listContacts(requireToken());
      emit({
        status: 'ready',
        contacts: page.items,
        nextOffset: page.nextOffset,
        error: null,
      });
      persist();
    } catch (error) {
      emit({ ...state, status: state.contacts.length > 0 ? 'ready' : 'error', error });
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

export async function loadMoreContacts(): Promise<void> {
  if (inFlight) return inFlight;
  if (state.nextOffset === null) return;
  inFlight = (async () => {
    try {
      const page = await listContacts(requireToken(), { offset: state.nextOffset ?? undefined });
      const seen = new Set(state.contacts.map((contact) => contact.userId));
      emit({
        status: 'ready',
        contacts: [...state.contacts, ...page.items.filter((contact) => !seen.has(contact.userId))],
        nextOffset: page.nextOffset,
        error: null,
      });
      persist();
    } catch (error) {
      emit({ ...state, error });
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

export async function addContact(username: string, name: string | null = null): Promise<Contact> {
  const contact = await apiAddContact(requireToken(), { username, name });
  const exists = state.contacts.some((item) => item.userId === contact.userId);
  emit({
    ...state,
    status: 'ready',
    contacts: order(
      exists
        ? state.contacts.map((item) => (item.userId === contact.userId ? contact : item))
        : [...state.contacts, contact],
    ),
    error: null,
  });
  persist();
  return contact;
}

export async function findPerson(username: string): Promise<PublicUser> {
  return apiFindUser(requireToken(), username);
}

export async function renameContact(userId: UserId, name: string | null): Promise<Contact> {
  const contact = await apiRenameContact(requireToken(), userId, name);
  emit({
    ...state,
    contacts: order(state.contacts.map((item) => (item.userId === userId ? contact : item))),
  });
  persist();
  return contact;
}

export async function removeContact(userId: UserId): Promise<void> {
  await apiRemoveContact(requireToken(), userId);
  emit({ ...state, contacts: state.contacts.filter((item) => item.userId !== userId) });
  persist();
}

onSignOut(clearContacts);
