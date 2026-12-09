import type { SessionId, UserId } from '@/types/id';

export type Language = 'ru' | 'en';

export type Consumable = {
  money: {
    balance: number;
    hold: number;
    available: number;
  };
  storage: {
    total: number;
    used: number;
    available: number;
  };
};

export type User = {
  id: UserId;
  username: string | null;
  name: string | null;
  email: string | null;
  language: Language;
  registered: boolean;
  profileMediaId: string | null;
};

export type PublicUser = {
  id: UserId;
  username: string | null;
  name: string | null;
  profileMediaId: string | null;
  avatarUrl: string | null;
};

export function displayName(
  name: string | null | undefined,
  username: string | null | undefined,
): string {
  return name?.trim() || username?.trim() || '';
}

export type Account = User & {
  consumables: Consumable;
  storagePrice: {
    perMb: number;
  };
};

export type Login = {
  token: string;
  user: User;
};

export type Session = {
  id: SessionId;
  createdAt: Date;
  expiresAt: Date;
  current: boolean;
};
