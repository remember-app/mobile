import { config } from '@/config';
import { copyText, readImage, readText } from '@/integrations/clipboard';
import { shareText } from '@/integrations/share';

export { copyText, readImage, readText, shareText };

export function inviteLink(token: string): string {
  const base = config.api.baseUrl.replace(/\/+$/, '');
  return `${base}/invite?token=${encodeURIComponent(token)}`;
}

const INVITE = /^[0-9A-Z]{6}$/;

function normalizeInvite(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  const upper = value.toUpperCase();
  if (INVITE.test(upper)) return upper;
  const compact = upper.replace(/[\s-]+/g, '');
  return INVITE.test(compact) ? compact : null;
}

export function parseInvite(text: string): string | null {
  const value = text.trim();
  if (!value) return null;
  const fromParam = /[?&](?:token|code)=([^&#\s]+)/i.exec(value)?.[1];
  if (fromParam) {
    try {
      return normalizeInvite(decodeURIComponent(fromParam));
    } catch {
      return null;
    }
  }
  const direct = normalizeInvite(value);
  if (direct) return direct;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return null;
  const word = /(?:^|[^0-9A-Za-z])([0-9A-Za-z]{6})(?![0-9A-Za-z])/.exec(value)?.[1];
  return word ? normalizeInvite(word) : null;
}

export function parseLoginCode(text: string): string | null {
  const value = text.trim();
  if (!value) return null;
  if (/^[\d\s-]+$/.test(value)) {
    const digits = value.replace(/\D/g, '');
    return digits ? digits.slice(0, 6) : null;
  }
  return /(?:^|\D)(\d{6})(?:\D|$)/.exec(value)?.[1] ?? null;
}

export async function copyInviteLink(token: string): Promise<void> {
  await copyText(inviteLink(token));
}

export async function shareInviteLink(token: string, title?: string): Promise<void> {
  const url = inviteLink(token);
  await shareText(title === undefined ? url : `${title} — ${url}`);
}
