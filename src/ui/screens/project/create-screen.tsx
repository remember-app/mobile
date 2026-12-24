import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { addMember, createProject, loadContacts, refreshSession } from '@/functionality';
import { displayName } from '@/models';
import { goBack } from '@/ui/back';
import { DescriptionField } from '@/ui/components/forms/description-field';
import { EventDates } from '@/ui/components/forms/event-dates';
import { ContactStrip } from '@/ui/components/people/contact-strip';
import { size } from '@/ui/format';
import { useAccount, useContacts } from '@/ui/hooks';
import { Board } from '@/ui/kit/chrome/bars';
import { Button } from '@/ui/kit/controls/button';
import { Field } from '@/ui/kit/controls/field';
import { Slider } from '@/ui/kit/controls/slider';
import { Text } from '@/ui/kit/primitives/text';
import { BackBar } from '@/ui/screens/chrome';
import { toggledInSet } from '@/ui/selection';
import { space } from '@/ui/theme';

export default function CreateScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [from, setFrom] = useState<Date | null>(null);
  const [to, setTo] = useState<Date | null>(null);
  const account = useAccount();
  const contactsState = useContacts();
  const contacts = contactsState.contacts;
  const [invited, setInvited] = useState<ReadonlySet<string>>(() => new Set());
  const [storageMb, setStorageMb] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const storage = account?.consumables.storage;
  const available = storage?.available ?? 0;
  const most = Math.floor(available / 1024 ** 2);
  const chosenMb = Math.min(storageMb, most);

  useEffect(() => {
    void loadContacts();
    void refreshSession().catch(() => undefined);
  }, []);

  const toggle = (id: string) => setInvited((was) => toggledInSet(was, id));

  return (
    <Board
      body={[styles.body, { paddingBottom: insets.bottom + space.s6 }]}
      refresh={() => Promise.allSettled([loadContacts(true), refreshSession(true)])}
      bar={<BackBar title={t('create.title')} />}
    >
      <Field
        label={t('create.name')}
        value={title}
        onChangeText={setTitle}
        placeholder={t('create.name')}
        maxLength={30}
      />
      <DescriptionField value={description} onChangeText={setDescription} />
      <EventDates
        from={from}
        to={to}
        onChange={(nextFrom, nextTo) => {
          setFrom(nextFrom);
          setTo(nextTo);
        }}
      />
      <ContactStrip
        contacts={contacts.map((contact) => ({
          id: contact.userId,
          name: displayName(contact.name, contact.username),
          avatarUrl: null,
        }))}
        selected={invited}
        onToggle={toggle}
      />
      <Slider
        value={chosenMb}
        onChange={setStorageMb}
        min={0}
        max={most}
        valueLabel={size(chosenMb * 1024 ** 2)}
        minLabel={size(0)}
        maxLabel={size(most * 1024 ** 2)}
        label={t('create.storage')}
      />
      <Button
        label={t('create.create')}
        variant="primary"
        disabled={busy || !title.trim() || !from}
        onPress={() => {
          if (busy || !title.trim() || !from) return;
          setBusy(true);
          setError(null);
          void (async () => {
            try {
              const project = await createProject({
                title: title.trim(),
                description: description.trim(),
                eventStart: from.toISOString(),
                eventEnd: to?.toISOString() ?? null,
                storage: chosenMb * 1024 ** 2,
              });
              const usernames = contacts.flatMap((contact) =>
                invited.has(contact.userId) && contact.username ? [contact.username] : [],
              );
              await Promise.allSettled(
                usernames.map((username) => addMember(project.id, username, 'contributor')),
              );
              goBack(router);
            } catch {
              setError(t('create.error'));
            } finally {
              setBusy(false);
            }
          })();
        }}
      />
      {error ? (
        <Text role="hint" tone="danger">
          {error}
        </Text>
      ) : null}
    </Board>
  );
}

const styles = StyleSheet.create({
  body: {
    paddingHorizontal: space.s5,
    paddingTop: space.s5,
    gap: space.s5,
  },
  note: {
    textAlignVertical: 'top',
  },
});
