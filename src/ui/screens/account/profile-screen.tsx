import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  Camera,
  ChevronRight,
  Clipboard,
  Coins,
  Database,
  ExternalLink,
  FileText,
  HardDrive,
  Info,
  Languages,
  LogOut,
  Music,
  Palette,
  Smartphone,
  Users,
} from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { config } from '@/config';
import {
  appInfo,
  applyAvatar,
  buyStorage,
  cachedCacheUsage,
  DEV_REFRESH_MARK,
  deleteAccount,
  isUsernameShapeValid,
  loadAvatar,
  loadContacts,
  loadOwnSongs,
  refreshCacheUsage,
  refreshSession,
  retryStorageBlocked,
  setName as saveName,
  setUsername as saveUsername,
  setAccountLanguage,
  signOut,
  uploadAvatar,
} from '@/functionality';
import { writeLanguage } from '@/functionality/settings/language';
import { health } from '@/integrations/api';
import { pickImage } from '@/integrations/media-library/pick-image';
import type { Language } from '@/types/language';
import { LinkBanner, useLinkImage } from '@/ui/components/common/link-image';
import { SettingsSelect } from '@/ui/components/forms/settings-select';
import { Person } from '@/ui/components/people/person';
import { confirmAction } from '@/ui/confirm';
import { money, size } from '@/ui/format';
import { useAccount, useAvatar, useContacts, useOwnSongs } from '@/ui/hooks';
import { applyLanguage } from '@/ui/i18n';
import { Board, pageBody } from '@/ui/kit/chrome/bars';
import { BottomSheet } from '@/ui/kit/chrome/bottom-sheet';
import { Button, IconButton } from '@/ui/kit/controls/button';
import { Field } from '@/ui/kit/controls/field';
import { Slider } from '@/ui/kit/controls/slider';
import { CircularSpinner } from '@/ui/kit/display/circular-spinner';
import { Avatar } from '@/ui/kit/primitives/avatar';
import { Divider } from '@/ui/kit/primitives/bits';
import { Card } from '@/ui/kit/primitives/card';
import { Icon } from '@/ui/kit/primitives/icon';
import { Text } from '@/ui/kit/primitives/text';
import { BackBar } from '@/ui/screens/chrome';
import { setTheme, space, themed, useTheme, useThemeChoice } from '@/ui/theme';

const LANGUAGES = ['ru', 'en'] as const;
const THEMES = ['system', 'light', 'dark'] as const;

const LANGUAGE_LABELS = {
  ru: 'profile.languages.ru',
  en: 'profile.languages.en',
} as const;

const THEME_LABELS = {
  system: 'profile.themes.system',
  light: 'profile.themes.light',
  dark: 'profile.themes.dark',
} as const;

const pad = (value: number): string => String(value).padStart(2, '0');

const stamp = (value: Date): string =>
  `${pad(value.getHours())}:${pad(value.getMinutes())} ${pad(value.getDate())}/${pad(value.getMonth() + 1)}/${value.getFullYear()}`;

const contourOf = (baseUrl: string): 'prod' | 'test' | 'local' => {
  try {
    const host = new URL(baseUrl).hostname;
    if (host === 'test-api.remember-app.fun') return 'test';
    if (host === 'api.remember-app.fun') return 'prod';
  } catch {
    // нечитаемый адрес считаем локальным
  }
  return 'local';
};

export default function ProfileScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { color } = useTheme();
  const styles = useStyles();
  const account = useAccount();
  const params = useLocalSearchParams<{ storage?: string }>();
  const avatar = useAvatar();
  const link = useLinkImage((mediaId) => {
    void applyAvatar(mediaId).catch(() => undefined);
  });
  const contacts = useContacts();
  const ownSongs = useOwnSongs();
  const [language, setLanguage] = useState<Language>(account?.language ?? 'ru');
  const [open, setOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const chosen = useThemeChoice();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [name, setName] = useState(account?.name ?? '');
  const [username, setUsername] = useState(account?.username ?? '');
  const [cacheBytes, setCacheBytes] = useState(() => cachedCacheUsage()?.total ?? 0);
  const [versionOpen, setVersionOpen] = useState(false);
  const [apiVersion, setApiVersion] = useState<string | null | undefined>(undefined);
  const [, setVersionTick] = useState(0);

  useEffect(() => {
    void loadAvatar();
    void loadContacts();
    void loadOwnSongs().catch(() => undefined);
  }, []);

  useEffect(() => {
    if (account) setLanguage(account.language);
  }, [account?.language]);

  useFocusEffect(
    useCallback(() => {
      let live = true;
      const cached = cachedCacheUsage();
      if (cached) setCacheBytes(cached.total);
      void refreshCacheUsage().then((usage) => {
        if (live) setCacheBytes(usage.total);
      });
      return () => {
        live = false;
      };
    }, []),
  );

  useEffect(() => {
    if (!versionOpen || !__DEV__) return;
    type Entry = { name?: string };
    type Observer = {
      observe: (options: { type: string; buffered?: boolean }) => void;
      disconnect: () => void;
    };
    type ObserverCtor = new (
      callback: (list: { getEntries: () => readonly Entry[] }) => void,
    ) => Observer;
    const Ctor = (globalThis as { PerformanceObserver?: ObserverCtor }).PerformanceObserver;
    if (!Ctor) return;
    let observer: Observer;
    try {
      observer = new Ctor((list) => {
        if (list.getEntries().some((entry) => entry.name === DEV_REFRESH_MARK)) {
          setVersionTick((value) => value + 1);
        }
      });
      observer.observe({ type: 'mark', buffered: true });
    } catch {
      return;
    }
    return () => observer.disconnect();
  }, [versionOpen]);

  const choose = (next: Language) => {
    setLanguage(next);
    setOpen(false);
    void writeLanguage(next);
    void applyLanguage(next);
    void setAccountLanguage(next).catch(() => undefined);
  };

  const storage = account?.consumables.storage;
  const balance = account?.consumables.money;
  const left = storage?.available ?? 0;
  const balanceLeft = balance?.available ?? 0;
  const perMb = account?.storagePrice.perMb ?? 0;
  const maxMb = Math.max(1, perMb > 0 ? Math.floor(balanceLeft / perMb) : 1);
  const [buying, setBuying] = useState(false);
  const [storageMb, setStorageMb] = useState(500);
  const storageRequested = useRef(false);
  useEffect(() => {
    if (params.storage !== '1' || !account || storageRequested.current) return;
    storageRequested.current = true;
    setStorageMb(500);
    setBuying(true);
  }, [account, params.storage]);
  const [buyBusy, setBuyBusy] = useState(false);
  const [balanceOpen, setBalanceOpen] = useState(false);
  const buyMb = Math.min(storageMb, maxMb);
  const buyCost = buyMb * perMb;
  const clean = username.trim().replace(/^@/, '');
  const valid = isUsernameShapeValid(clean);

  const openEdit = () => {
    setName(account?.name ?? '');
    setUsername(account?.username ?? '');
    setEditing(true);
  };

  const save = async () => {
    if (!valid || saving) return;
    setSaving(true);
    setFailed(false);
    try {
      await saveName(name.trim() || null);
      await saveUsername(clean);
      setEditing(false);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };

  const pickAvatar = async () => {
    const image = await pickImage('avatar');
    if (!image) return;
    await uploadAvatar(image.uri, image.fileName).catch(() => undefined);
  };

  const info = appInfo();
  const buildLabel = `${info.version ?? '—'} (${info.build ?? '—'})`;
  const contour = contourOf(config.api.baseUrl);
  const apiLabel = `${apiVersion ?? '—'} (${contour})`;
  const lastUpdate = info.updatedAt;
  const versionRows: { label: string; value: string }[] = [
    { label: t('profile.versionBuild'), value: buildLabel },
    { label: t('profile.versionApi'), value: apiLabel },
    { label: t('profile.versionUpdated'), value: lastUpdate ? stamp(lastUpdate) : '—' },
  ];
  const privacyUrl = `${config.api.baseUrl.replace(/\/+$/, '')}/privacy`;
  const openVersion = () => {
    setApiVersion(undefined);
    setVersionOpen(true);
    void health()
      .then((wire) => setApiVersion(wire.version))
      .catch(() => setApiVersion(null));
  };

  if (!account) return null;

  return (
    <Board
      body={pageBody}
      refresh={async () => {
        await Promise.allSettled([
          refreshSession(true),
          loadAvatar(true),
          loadContacts(true),
          loadOwnSongs(true),
        ]);
        const usage = await refreshCacheUsage(true);
        setCacheBytes(usage.total);
      }}
      bar={
        <BackBar
          title={t('profile.title')}
          right={
            <IconButton
              icon={LogOut}
              label={t('profile.logout')}
              tone="surface"
              size={44}
              onPress={() =>
                confirmAction({
                  confirm: t('profile.logout'),
                  destructive: true,
                  extra: {
                    text: t('profile.deleteAccount'),
                    onPress: () =>
                      confirmAction({
                        confirm: t('profile.deleteAccountConfirm'),
                        destructive: true,
                        onConfirm: () => {
                          void deleteAccount().finally(() => router.replace('/onboarding/welcome'));
                        },
                      }),
                  },
                  onConfirm: () => {
                    void signOut().finally(() => router.replace('/onboarding/welcome'));
                  },
                })
              }
            />
          }
        />
      }
    >
      {open || themeOpen ? (
        <Pressable
          style={styles.overlay}
          onPress={() => {
            setOpen(false);
            setThemeOpen(false);
          }}
        />
      ) : null}
      <Card label={t('profile.edit')} onPress={openEdit} style={[styles.pad, styles.person]}>
        <Person
          name={account.name}
          username={account.username}
          size={64}
          heading
          note={account.email ?? ''}
          uri={avatar.url}
          style={styles.personRoot}
          nameStyle={styles.personName}
        />
      </Card>

      <Card style={styles.pad}>
        <Pressable
          accessibilityRole="button"
          style={styles.row}
          onPress={() => {
            setStorageMb(500);
            setBuying(true);
          }}
        >
          <View style={styles.label}>
            <Icon icon={HardDrive} size={18} color={color.muted} />
            <Text role="row" numberOfLines={1} style={styles.labelText}>
              {t('profile.storage')}
            </Text>
          </View>
          <View style={styles.value}>
            <Text role="rowPlain" tone="muted">
              {size(left)}
            </Text>
            <ChevronRight size={18} color={color.muted} />
          </View>
        </Pressable>
        <Divider style={styles.fullDivider} />
        <Pressable
          accessibilityRole="button"
          style={styles.row}
          onPress={() => setBalanceOpen(true)}
        >
          <View style={styles.label}>
            <Icon icon={Coins} size={18} color={color.muted} />
            <Text role="row" numberOfLines={1} style={styles.labelText}>
              {t('profile.tokens')}
            </Text>
          </View>
          <View style={styles.value}>
            <Text role="rowPlain" tone="muted">
              {money(balanceLeft)}
            </Text>
            <ChevronRight size={18} color={color.muted} />
          </View>
        </Pressable>
      </Card>

      <Card style={[styles.pad, styles.settingsCard]}>
        <SettingsSelect
          label={t('profile.language')}
          value={t(LANGUAGE_LABELS[language])}
          open={open}
          onToggle={() => {
            setOpen((was) => !was);
            setThemeOpen(false);
          }}
          options={LANGUAGES.map((item) => ({
            value: item,
            label: t(LANGUAGE_LABELS[item]),
            selected: item === language,
          }))}
          onChange={choose}
          icon={Languages}
        />
        <Divider style={styles.fullDivider} />
        <SettingsSelect
          label={t('profile.theme')}
          value={t(THEME_LABELS[chosen])}
          open={themeOpen}
          onToggle={() => {
            setThemeOpen((was) => !was);
            setOpen(false);
          }}
          options={THEMES.map((item) => ({
            value: item,
            label: t(THEME_LABELS[item]),
            selected: item === chosen,
          }))}
          onChange={(next) => {
            setThemeOpen(false);
            void setTheme(next);
          }}
          icon={Palette}
        />
      </Card>

      <Card style={styles.pad}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('profile.contacts')}
          onPress={() => router.navigate('/contacts')}
          style={styles.row}
        >
          <View style={styles.label}>
            <Icon icon={Users} size={18} color={color.muted} />
            <Text role="row" numberOfLines={1} style={styles.labelText}>
              {t('profile.contacts')}
            </Text>
          </View>
          <View style={styles.value}>
            <Text role="rowPlain" tone="muted">
              {contacts.contacts.length}
            </Text>
            <ChevronRight size={18} color={color.muted} />
          </View>
        </Pressable>
        <Divider style={styles.fullDivider} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('profile.songs')}
          onPress={() => router.navigate('/songs')}
          style={styles.row}
        >
          <View style={styles.label}>
            <Icon icon={Music} size={18} color={color.muted} />
            <Text role="row" numberOfLines={1} style={styles.labelText}>
              {t('profile.songs')}
            </Text>
          </View>
          <View style={styles.value}>
            <Text role="rowPlain" tone="muted">
              {ownSongs.items.length}
            </Text>
            <ChevronRight size={18} color={color.muted} />
          </View>
        </Pressable>
      </Card>

      <Card onPress={() => router.navigate('/cache')} style={[styles.pad, styles.row]}>
        <View style={styles.label}>
          <Icon icon={Database} size={18} color={color.muted} />
          <Text role="row" numberOfLines={1} style={styles.labelText}>
            {t('profile.cache')}
          </Text>
        </View>
        <View style={styles.value}>
          <Text role="rowPlain" tone="muted">
            {size(cacheBytes)}
          </Text>
          <ChevronRight size={18} color={color.muted} />
        </View>
      </Card>

      <Card style={styles.pad}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('profile.appVersion')}
          onPress={openVersion}
          style={styles.row}
        >
          <View style={styles.label}>
            <Icon icon={Smartphone} size={18} color={color.muted} />
            <Text role="row" numberOfLines={1} style={styles.labelText}>
              {t('profile.appVersion')}
            </Text>
          </View>
          <View style={styles.value}>
            <Text role="rowPlain" tone="muted">
              {buildLabel}
            </Text>
            <ChevronRight size={18} color={color.muted} />
          </View>
        </Pressable>
        <Divider style={styles.fullDivider} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('profile.about')}
          onPress={() => router.navigate('/about')}
          style={styles.row}
        >
          <View style={styles.label}>
            <Icon icon={Info} size={18} color={color.muted} />
            <Text role="row" numberOfLines={1} style={styles.labelText}>
              {t('profile.about')}
            </Text>
          </View>
          <View style={styles.value}>
            <ChevronRight size={18} color={color.muted} />
          </View>
        </Pressable>
        <Divider style={styles.fullDivider} />
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={t('profile.privacy')}
          onPress={() => void Linking.openURL(privacyUrl).catch(() => undefined)}
          style={styles.row}
        >
          <View style={styles.label}>
            <Icon icon={FileText} size={18} color={color.muted} />
            <Text role="row" numberOfLines={1} style={styles.labelText}>
              {t('profile.privacy')}
            </Text>
          </View>
          <View style={styles.value}>
            <ExternalLink size={18} color={color.muted} />
          </View>
        </Pressable>
      </Card>

      <BottomSheet visible={versionOpen} onClose={() => setVersionOpen(false)}>
        <Text role="title">{t('profile.appVersion')}</Text>
        <View style={styles.versionList}>
          {versionRows.map((row, index) => (
            <View key={row.label}>
              {index === 0 ? null : <Divider />}
              <View style={styles.versionRow}>
                <Text role="bodySm" tone="muted" style={styles.versionLabel}>
                  {row.label}
                </Text>
                <Text role="bodySm" style={styles.versionValue}>
                  {row.value}
                </Text>
              </View>
            </View>
          ))}
        </View>
      </BottomSheet>

      <BottomSheet
        visible={editing}
        onClose={() => {
          setEditing(false);
          link.clear();
        }}
      >
        {link.failed !== null ? <LinkBanner link={link.failed} /> : null}
        <View style={styles.avatarWrap}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('profile.changePhoto')}
            onPress={() => void pickAvatar()}
            style={styles.avatarEdit}
          >
            <Avatar name={account.name} username={account.username} size={72} uri={avatar.url} />
            <View
              pointerEvents="none"
              style={[
                styles.avatarBadge,
                styles.avatarBadgeRight,
                { backgroundColor: color.paper, borderColor: color.surface },
              ]}
            >
              <Camera size={14} color={color.ink} />
            </View>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('profile.pasteImage')}
            onPress={() => void link.paste()}
            style={[
              styles.avatarBadge,
              styles.avatarBadgeLeft,
              { backgroundColor: color.paper, borderColor: color.surface },
            ]}
          >
            {link.busy ? <CircularSpinner size={14} /> : <Clipboard size={14} color={color.ink} />}
          </Pressable>
        </View>
        <View style={styles.form}>
          <Field
            label={t('profile.name')}
            value={name}
            onChangeText={setName}
            placeholder={t('profile.name')}
            autoCapitalize="words"
          />
          <Field
            label={t('profile.nick')}
            value={username}
            onChangeText={setUsername}
            placeholder={t('profile.nick')}
            prefix="@"
            autoCapitalize="none"
            autoCorrect={false}
          />
          {failed ? (
            <Text role="hint" tone="danger">
              {t('common.saveFailed')}
            </Text>
          ) : null}
          <Button
            label={t('action.save')}
            variant="primary"
            disabled={!valid || saving}
            onPress={save}
          />
        </View>
      </BottomSheet>

      <BottomSheet visible={buying} onClose={() => setBuying(false)}>
        <Slider
          value={buyMb}
          onChange={setStorageMb}
          min={1}
          max={maxMb}
          valueLabel={size(buyMb * 1024 ** 2)}
          minLabel={size(1024 ** 2)}
          maxLabel={size(maxMb * 1024 ** 2)}
          label={t('profile.storage')}
        />
        <Button
          label={t('profile.buyStorage')}
          price={money(buyCost)}
          disabled={buyBusy || perMb <= 0 || buyMb < 1}
          onPress={() => {
            if (buyBusy) return;
            setBuyBusy(true);
            void buyStorage(buyMb * 1024 ** 2)
              .then(() => {
                setBuying(false);
                setStorageMb(500);
                retryStorageBlocked();
              })
              .finally(() => setBuyBusy(false));
          }}
        />
      </BottomSheet>

      <BottomSheet visible={balanceOpen} onClose={() => setBalanceOpen(false)}>
        <Text role="title">{t('profile.tokens')}</Text>
        <Text role="figureSm">{money(balanceLeft)}</Text>
        {balance && balance.hold > 0 ? (
          <Text role="meta">{t('profile.held', { amount: money(balance.hold) })}</Text>
        ) : null}
      </BottomSheet>
    </Board>
  );
}

const useStyles = themed(() =>
  StyleSheet.create({
    overlay: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      zIndex: 10,
    },
    person: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s4,
      paddingVertical: space.s4,
    },
    personRoot: {
      flex: 1,
      minWidth: 0,
    },
    personName: {
      maxWidth: '60%',
    },
    form: {
      gap: space.s4,
    },
    avatarWrap: {
      alignSelf: 'center',
      position: 'relative',
      width: 72,
      height: 72,
    },
    avatarEdit: {
      width: 72,
      height: 72,
    },
    avatarBadgeRight: {
      right: -6,
    },
    avatarBadgeLeft: {
      left: -6,
    },
    avatarBadge: {
      position: 'absolute',
      bottom: -6,
      width: 26,
      height: 26,
      borderRadius: 13,
      borderWidth: 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    fullDivider: {
      marginHorizontal: -space.s4,
    },
    pad: {
      paddingHorizontal: space.s4,
    },
    row: {
      minHeight: 52,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: space.s3,
    },
    label: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s2,
      flexShrink: 1,
    },
    labelText: {
      flexShrink: 1,
    },
    value: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s2,
    },
    settingsCard: {
      zIndex: 20,
    },
    versionList: {
      gap: space.s1,
    },
    versionRow: {
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: space.s3,
      paddingVertical: space.s2,
    },
    versionLabel: {
      flexShrink: 0,
    },
    versionValue: {
      flex: 1,
      textAlign: 'right',
    },
  }),
);
