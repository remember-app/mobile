import { Mail } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { Board, pageBody } from '@/ui/kit/chrome/bars';
import { Card } from '@/ui/kit/primitives/card';
import { Text } from '@/ui/kit/primitives/text';
import { BackBar } from '@/ui/screens/chrome';
import { space, themed, useTheme } from '@/ui/theme';

const CONTACT = 'dev@noxlabs.xyz';

export default function AboutScreen() {
  const { t } = useTranslation();
  const { color } = useTheme();
  const styles = useStyles();
  return (
    <Board bar={<BackBar title={t('about.title')} />} body={pageBody}>
      <View style={styles.hero}>
        <Text role="heroSm">Remember</Text>
      </View>
      <Card style={styles.card}>
        <Text role="title">{t('about.whatTitle')}</Text>
        <Text role="body" tone="muted">
          {t('about.whatText')}
        </Text>
      </Card>
      <Card style={styles.card}>
        <Text role="title">{t('about.montageTitle')}</Text>
        <Text role="body" tone="muted">
          {t('about.montageText1')}
        </Text>
        <Text role="body" tone="muted">
          {t('about.montageText2')}
        </Text>
        <Text role="body" tone="muted">
          {t('about.montageText3')}
        </Text>
        <Text role="body" tone="muted">
          {t('about.montageText4')}
        </Text>
      </Card>
      <Card style={styles.card}>
        <Text role="title">{t('about.privacyTitle')}</Text>
        <Text role="body" tone="muted">
          {t('about.privacyText')}
        </Text>
      </Card>
      <Card style={styles.card}>
        <Text role="title">{t('about.developerTitle')}</Text>
        <Text role="body" tone="muted">
          {t('about.developerText')}
        </Text>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={CONTACT}
          onPress={() => void Linking.openURL(`mailto:${CONTACT}`).catch(() => undefined)}
          style={styles.contact}
        >
          <Mail size={18} color={color.muted} />
          <Text role="row">{CONTACT}</Text>
        </Pressable>
      </Card>
      <Text role="meta" style={styles.copyright}>
        {t('about.copyright')}
      </Text>
    </Board>
  );
}

const useStyles = themed(({ color }) =>
  StyleSheet.create({
    hero: {
      paddingTop: space.s2,
      paddingBottom: space.s1,
    },
    card: {
      padding: space.s4,
      gap: space.s2,
    },
    contact: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s2,
      minHeight: 40,
      marginTop: space.s1,
    },
    copyright: {
      textAlign: 'center',
      color: color.muted,
    },
  }),
);
