import { Image as ExpoImage } from 'expo-image';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ClipboardPaste, Mail } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Keyboard, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { KeyboardController, useAnimatedKeyboard } from 'react-native-keyboard-controller';
import Animated, {
  cancelAnimation,
  Easing,
  Extrapolation,
  FadeIn,
  FadeOut,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import {
  acceptInvite,
  checkEmail,
  checkInvite,
  clearPendingInvite,
  confirmCode,
  isUsernameShapeValid,
  loadSystemMedia,
  parseInvite,
  parseLoginCode,
  pendingInvite,
  readLastEmail,
  readText,
  requestCode,
  sessionState,
  setUsername,
  stashInvite,
  systemMediaState,
  writeLastEmail,
} from '@/functionality';
import { ClipboardPasteButton, isPasteButtonAvailable } from '@/integrations/clipboard';
import { ArrowField } from '@/ui/components/forms/arrow-field';
import { CodeInput, type CodeOutcome } from '@/ui/components/forms/code-input';
import { useSystemMedia } from '@/ui/hooks';
import { Button } from '@/ui/kit/controls/button';
import type { TextInputRef } from '@/ui/kit/controls/field';
import { PRESS } from '@/ui/kit/internal/interaction';
import { Text } from '@/ui/kit/primitives/text';
import { radius, space, useTheme } from '@/ui/theme';

const logoByTheme = {
  light: require('../../../../assets/logo/logo-2048x2048-light.svg'),
  dark: require('../../../../assets/logo/logo-2048x2048.svg'),
};

const SLIDE_MS = 6000;
const STEP_MS = 520;
const PREPARING_MS = 3000;
const READY_HOLD_MS = 900;
const BRAND_RISE_MS = 900;
const PHOTO_IN_MS = 1000;
const AUTO_BUTTON_MS = 5000;
const LOGO_SIZE = 80;
const CAPTION_RAISE = space.s4;
const CAPTION_CARD_SHIFT = (10 * (1 - 0.7)) / (1.4 - 0.7);
type Phase = 'providers' | 'email' | 'invite' | 'code' | 'username';
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

let introTaken = false;

/** Экран загрузки онбординга показываем только при холодном открытии приложения. */
function takeIntro(): boolean {
  if (introTaken) return false;
  introTaken = true;
  return true;
}

export default function OnboardingScreen() {
  const { t, i18n } = useTranslation();
  const { color, name } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [index, setIndex] = useState(0);
  const [stepIndex, setStepIndex] = useState(0);
  const [email, setEmail] = useState('');
  const [phase, setPhase] = useState<Phase>('providers');
  const [code, setCode] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [username, setUsernameText] = useState('');
  const [outcome, setOutcome] = useState<CodeOutcome | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [coldIntro] = useState(takeIntro);
  const [loaded, setLoaded] = useState(!coldIntro);
  const [revealed, setRevealed] = useState(!coldIntro);
  const router = useRouter();
  const step = useSharedValue(0);
  const drift = useSharedValue(0);
  const intro = useSharedValue(coldIntro ? 0 : 1);
  const pulse = useSharedValue(0);
  const photoIn = useSharedValue(coldIntro ? 0 : 1);
  const preparingOpacity = useSharedValue(0);
  const readyOpacity = useSharedValue(0);
  const brandHeight = useSharedValue(0);
  const actionSize = useSharedValue(160 + insets.bottom);
  const reducedMotion = useReducedMotion();
  const stepDuration = useRef(STEP_MS);
  const input = useRef<TextInputRef>(null);
  const codeInput = useRef<TextInputRef>(null);
  const pending = useRef<(() => void | Promise<void>) | null>(null);
  const autoInvite = useRef<string | null>(null);
  const touched = useRef(false);
  const seenStep = useRef(false);
  const keyboard = useAnimatedKeyboard();
  const media = useSystemMedia();
  const slides = media.filter((item) => item.name.startsWith('onboarding-'));
  const slide = slides.length > 0 ? slides[index % slides.length] : undefined;
  const caption = slide?.captions?.[i18n.language === 'ru' ? 'ru' : 'en'] ?? null;

  const cardTop = insets.top + space.s4;
  const cardLeft = space.s4;
  const cardWidth = width - cardLeft * 2;
  const keyboardRoom = Math.min(height * 0.3, 260);
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  useEffect(() => {
    step.value = withTiming(stepIndex, {
      duration: stepDuration.current,
      easing: Easing.inOut(Easing.cubic),
    });
  }, [step, stepIndex]);

  useEffect(() => {
    if (reducedMotion) {
      drift.value = 0;
      return;
    }
    drift.value = withRepeat(
      withTiming(1, { duration: SLIDE_MS * 2, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
  }, [drift, reducedMotion]);

  useEffect(() => {
    if (!coldIntro || reducedMotion) return;
    pulse.value = withRepeat(
      withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
    return () => cancelAnimation(pulse);
  }, [coldIntro, pulse, reducedMotion]);

  useEffect(() => {
    if (!seenStep.current) {
      seenStep.current = true;
      return;
    }
    if (stepIndex !== 0) touched.current = true;
  }, [stepIndex]);

  useEffect(() => {
    if (stepIndex !== 2) {
      void KeyboardController.dismiss();
      return;
    }
    if (phase === 'email' || phase === 'username') input.current?.focus();
    if (phase === 'invite' || phase === 'code') codeInput.current?.focus();
  }, [phase, stepIndex]);

  useEffect(() => {
    const sync = (event: { duration?: number }) => {
      stepDuration.current = event.duration || STEP_MS;
    };
    const show = Keyboard.addListener('keyboardWillShow', sync);
    const hide = Keyboard.addListener('keyboardWillHide', sync);
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  useEffect(() => {
    let live = true;
    void (async () => {
      await loadSystemMedia();
      const first = systemMediaState().find((item) => item.name.startsWith('onboarding-'));
      if (first) {
        try {
          await ExpoImage.loadAsync({ uri: first.url });
        } catch (error) {
          console.warn('onboarding slide could not be preloaded:', error);
        }
      }
      if (live) setLoaded(true);
    })();
    void readLastEmail().then((saved) => {
      if (saved) setEmail(saved);
    });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!coldIntro || loaded) return;
    const timer = setTimeout(() => {
      preparingOpacity.value = withTiming(1, { duration: 600, easing: Easing.out(Easing.cubic) });
    }, PREPARING_MS);
    return () => clearTimeout(timer);
  }, [coldIntro, loaded, preparingOpacity]);

  const reveal = useCallback(() => {
    photoIn.value = withTiming(1, { duration: PHOTO_IN_MS, easing: Easing.out(Easing.cubic) });
    setRevealed(true);
  }, [photoIn]);

  useEffect(() => {
    if (!coldIntro || !loaded) return;
    preparingOpacity.value = withTiming(0, { duration: 260, easing: Easing.out(Easing.cubic) });
    readyOpacity.value = withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic) });
    const timer = setTimeout(() => {
      readyOpacity.value = withTiming(0, { duration: 520, easing: Easing.in(Easing.cubic) });
      pulse.value = withTiming(0, { duration: 460, easing: Easing.out(Easing.cubic) });
      intro.value = withDelay(
        160,
        withTiming(
          1,
          { duration: BRAND_RISE_MS, easing: Easing.bezier(0.22, 0.61, 0.36, 1) },
          (finished) => {
            if (finished) scheduleOnRN(reveal);
          },
        ),
      );
    }, READY_HOLD_MS);
    return () => clearTimeout(timer);
  }, [coldIntro, intro, loaded, preparingOpacity, pulse, readyOpacity, reveal]);

  useEffect(() => {
    if (!revealed) return;
    const timer = setTimeout(() => {
      if (!touched.current) setStepIndex(1);
    }, AUTO_BUTTON_MS);
    return () => clearTimeout(timer);
  }, [revealed]);

  useEffect(() => {
    if (!revealed || slides.length === 0) return;
    const rotation = setInterval(() => {
      setIndex((value) => (value + 1) % slides.length);
    }, SLIDE_MS);
    return () => clearInterval(rotation);
  }, [revealed, slides.length]);

  const enterEmail = useCallback(() => {
    stepDuration.current = STEP_MS;
    setPhase('email');
    setStepIndex(2);
  }, []);

  const submitEmail = useCallback(async () => {
    const value = email.trim();
    if (!emailValid || busy) return;
    setBusy(true);
    setError(null);
    try {
      const registered = await checkEmail(value);
      void writeLastEmail(value);
      setCode('');
      setInviteCode('');
      if (registered) {
        await requestCode(value);
        setPhase('code');
      } else {
        setPhase('invite');
      }
    } catch {
      setError(t('onboarding.email.error'));
    } finally {
      setBusy(false);
    }
  }, [busy, email, emailValid, t]);

  const resendCode = useCallback(async () => {
    const value = email.trim();
    if (!value || busy) return;
    setBusy(true);
    setError(null);
    try {
      await requestCode(value);
    } catch {
      setError(t('onboarding.email.error'));
    } finally {
      setBusy(false);
    }
  }, [busy, email, t]);

  const onOutcomeSettled = useCallback(() => {
    const action = pending.current;
    pending.current = null;
    setOutcome(null);
    void action?.();
  }, []);

  const finish = useCallback(async () => {
    const invite = pendingInvite();
    if (invite) {
      clearPendingInvite();
      try {
        const result = await acceptInvite(invite);
        if ('project' in result) {
          router.replace({ pathname: '/project/[id]', params: { id: result.project.id } });
          return;
        }
      } catch (error) {
        // протухшее приглашение не должно останавливать вход
        console.warn('pending invite could not be accepted:', error);
      }
    }
    router.replace('/home');
  }, [router]);

  const verifyInvite = useCallback(
    async (next: string) => {
      if (next.length !== 6 || busy) return;
      setBusy(true);
      setError(null);
      try {
        await checkInvite(next);
        stashInvite(next);
        await requestCode(email.trim());
        pending.current = () => {
          setCode('');
          setPhase('code');
        };
        setOutcome('ok');
      } catch {
        if (pendingInvite() === next) clearPendingInvite();
        setError(t('onboarding.invite.invalid'));
        pending.current = () => setInviteCode('');
        setOutcome('error');
      } finally {
        setBusy(false);
      }
    },
    [busy, email, t],
  );

  useEffect(() => {
    if (phase !== 'invite' || busy) return;
    const saved = pendingInvite();
    if (!saved || autoInvite.current === saved) return;
    autoInvite.current = saved;
    setInviteCode(saved);
    void verifyInvite(saved);
  }, [busy, phase, verifyInvite]);

  const verifyCode = useCallback(
    async (next: string) => {
      if (next.length !== 6 || busy) return;
      setBusy(true);
      setError(null);
      try {
        await confirmCode(email.trim(), next);
        void writeLastEmail(email.trim());
        if (sessionState().status === 'needs-username') {
          pending.current = () => {
            setUsernameText('');
            setPhase('username');
          };
        } else {
          pending.current = finish;
        }
        setOutcome('ok');
      } catch {
        setError(t('onboarding.code.error'));
        pending.current = () => setCode('');
        setOutcome('error');
      } finally {
        setBusy(false);
      }
    },
    [busy, email, finish, t],
  );

  const applyInvite = useCallback(
    (next: string) => {
      setError(null);
      setInviteCode(next);
      if (next.length === 6) void verifyInvite(next);
    },
    [verifyInvite],
  );

  const pasteInvite = useCallback(
    (text: string) => {
      const next = parseInvite(text);
      if (!next) {
        setError(t('onboarding.invite.notFound'));
        setInviteCode('');
        return;
      }
      applyInvite(next);
    },
    [applyInvite, t],
  );

  const typeInvite = useCallback(
    (raw: string) => {
      const value = raw.trim();
      if (!value) {
        setInviteCode('');
        return;
      }
      const compact = value.replace(/[\s-]+/g, '');
      const shaped = /^[0-9A-Za-z\s-]+$/.test(value);
      if (shaped && (compact.length <= 6 || !/\s/.test(value))) {
        applyInvite(
          value
            .toUpperCase()
            .replace(/[^0-9A-Z]/g, '')
            .slice(0, 6),
        );
        return;
      }
      pasteInvite(value);
    },
    [applyInvite, pasteInvite],
  );

  const applyLogin = useCallback(
    (next: string) => {
      setError(null);
      setCode(next);
      if (next.length === 6) void verifyCode(next);
    },
    [verifyCode],
  );

  const pasteLogin = useCallback(
    (text: string) => {
      const next = parseLoginCode(text);
      if (next?.length !== 6) {
        setError(t('onboarding.code.notFound'));
        setCode('');
        return;
      }
      applyLogin(next);
    },
    [applyLogin, t],
  );

  const typeLogin = useCallback(
    (raw: string) => {
      const value = raw.trim();
      if (!value) {
        setCode('');
        return;
      }
      if (/^[\d\s-]+$/.test(value) && value.replace(/\D/g, '').length <= 6) {
        applyLogin(value.replace(/\D/g, ''));
        return;
      }
      pasteLogin(value);
    },
    [applyLogin, pasteLogin],
  );

  const submitUsername = useCallback(async () => {
    const value = username.trim();
    if (!isUsernameShapeValid(value) || busy) return;
    setBusy(true);
    setError(null);
    try {
      await setUsername(value);
    } catch {
      setError(t('onboarding.username.taken'));
      setBusy(false);
      return;
    }
    await finish();
    setBusy(false);
  }, [busy, finish, t, username]);

  const blurInput = useCallback(() => {
    if (phase === 'email' || phase === 'username') input.current?.blur();
    if (phase === 'invite' || phase === 'code') codeInput.current?.blur();
    void KeyboardController.dismiss();
    setStepIndex(1);
  }, [phase]);

  const togglePhoto = useCallback(() => {
    if (!revealed) return;
    if (phase !== 'providers') {
      blurInput();
      return;
    }
    if (stepIndex === 2) {
      void KeyboardController.dismiss();
      return;
    }
    stepDuration.current = STEP_MS;
    setStepIndex(stepIndex === 0 ? 1 : 0);
  }, [blurInput, phase, revealed, stepIndex]);

  const photoStyle = useAnimatedStyle(() => {
    const keyboardHeight = Math.max(keyboardRoom, keyboard.height.value);
    const cardStep1Height = Math.max(180, height - cardTop - actionSize.value - space.s3);
    const cardStep2Height = Math.max(
      160,
      height - cardTop - actionSize.value - keyboardHeight - space.s3,
    );
    return {
      top: interpolate(step.value, [0, 1, 2], [0, cardTop, cardTop], Extrapolation.CLAMP),
      left: interpolate(step.value, [0, 1, 2], [0, cardLeft, cardLeft], Extrapolation.CLAMP),
      width: interpolate(step.value, [0, 1, 2], [width, cardWidth, cardWidth], Extrapolation.CLAMP),
      height: interpolate(
        step.value,
        [0, 1, 2],
        [height, cardStep1Height, cardStep2Height],
        Extrapolation.CLAMP,
      ),
      borderRadius: interpolate(
        step.value,
        [0, 1, 2],
        [0, radius.section, radius.section],
        Extrapolation.CLAMP,
      ),
    };
  });

  const brandStyle = useAnimatedStyle(() => {
    const keyboardHeight = Math.max(keyboardRoom, keyboard.height.value);
    const cardStep1Height = Math.max(180, height - cardTop - actionSize.value - space.s3);
    const cardStep2Height = Math.max(
      160,
      height - cardTop - actionSize.value - keyboardHeight - space.s3,
    );
    const containerHeight = interpolate(
      step.value,
      [0, 1, 2],
      [height, cardStep1Height, cardStep2Height],
      Extrapolation.CLAMP,
    );
    const targetTop = interpolate(
      step.value,
      [0, 1, 2],
      [insets.top + space.s4, space.s3, space.s3],
      Extrapolation.CLAMP,
    );
    const rise = targetTop - (containerHeight - brandHeight.value) / 2;
    return {
      transform: [
        { translateY: intro.value * rise },
        { scale: interpolate(step.value, [1, 2], [1, 0.72], Extrapolation.CLAMP) },
      ],
    };
  });

  const pulseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + pulse.value * 0.05 }],
  }));

  const photoRevealStyle = useAnimatedStyle(() => ({
    opacity: photoIn.value,
  }));

  const preparingStyle = useAnimatedStyle(() => ({
    opacity: preparingOpacity.value,
    transform: [{ translateY: (1 - preparingOpacity.value) * 6 }],
  }));

  const readyStyle = useAnimatedStyle(() => ({
    opacity: readyOpacity.value,
    transform: [{ translateY: (1 - readyOpacity.value) * 6 }],
  }));

  const scrimStyle = useAnimatedStyle(() => ({
    opacity: interpolate(step.value, [1, 2], [1, 0.7], Extrapolation.CLAMP),
  }));

  const zoomStyle = useAnimatedStyle(() => ({
    transform: [{ scale: interpolate(drift.value, [0, 1], [1, 1.06]) }],
  }));

  const captionStyle = useAnimatedStyle(() => ({
    left: interpolate(step.value, [0, 1, 2], [space.s7, space.s4, space.s4], Extrapolation.CLAMP),
    right: interpolate(step.value, [0, 1, 2], [space.s7, space.s4, space.s4], Extrapolation.CLAMP),
    opacity: interpolate(step.value, [1, 1.4], [1, 0], Extrapolation.CLAMP),
    transform: [
      {
        translateY: interpolate(
          step.value,
          [0, 1, 2],
          [-CAPTION_RAISE, CAPTION_CARD_SHIFT, CAPTION_CARD_SHIFT + 10],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));

  const actionStyle = useAnimatedStyle(() => ({
    height: interpolate(
      step.value,
      [0, 1, 2],
      [0, actionSize.value, actionSize.value],
      Extrapolation.CLAMP,
    ),
    opacity: interpolate(step.value, [0, 1], [0, 1], Extrapolation.CLAMP),
    transform: [
      {
        translateY: interpolate(
          step.value,
          [1, 2],
          [0, -Math.max(keyboardRoom, keyboard.height.value)],
          Extrapolation.CLAMP,
        ),
      },
    ],
  }));

  return (
    <View style={[styles.root, { backgroundColor: color.ink }]}>
      <StatusBar style="light" />
      <AnimatedPressable onPress={togglePhoto} style={[styles.photo, photoStyle]}>
        <Animated.View style={[StyleSheet.absoluteFill, photoRevealStyle]}>
          {slide ? (
            <Animated.View
              key={slide.mediaId}
              style={StyleSheet.absoluteFill}
              entering={FadeIn.duration(1000)}
              exiting={FadeOut.duration(800)}
            >
              <Animated.Image
                source={{ uri: slide.url }}
                resizeMode="cover"
                style={[StyleSheet.absoluteFill, zoomStyle]}
              />
              {caption ? (
                <Animated.View style={[styles.caption, captionStyle]} pointerEvents="none">
                  <Text role="displaySm" tone="onFill" style={styles.captionText}>
                    {caption}
                  </Text>
                </Animated.View>
              ) : null}
            </Animated.View>
          ) : null}
          <Animated.View style={[styles.scrim, scrimStyle]} />
        </Animated.View>
        <View style={styles.brand}>
          <Animated.View
            style={[styles.brandInner, brandStyle]}
            onLayout={(event) => {
              brandHeight.value = event.nativeEvent.layout.height;
            }}
          >
            <Text role="heroSm" tone="paper">
              Remember
            </Text>
            <Animated.View style={pulseStyle}>
              <ExpoImage source={logoByTheme[name]} contentFit="contain" style={styles.logo} />
            </Animated.View>
            <View style={styles.status} pointerEvents="none">
              <Animated.View style={[styles.statusLine, preparingStyle]}>
                <Text role="lead" tone="muted">
                  {t('onboarding.welcome.preparing')}
                </Text>
              </Animated.View>
              <Animated.View style={[styles.statusLine, readyStyle]}>
                <Text role="lead" tone="muted">
                  {t('onboarding.welcome.ready')}
                </Text>
              </Animated.View>
            </View>
          </Animated.View>
        </View>
      </AnimatedPressable>

      <Animated.View style={[styles.action, actionStyle]}>
        <View
          style={[styles.actionInner, { paddingBottom: insets.bottom }]}
          onLayout={(event) => {
            actionSize.value = withTiming(event.nativeEvent.layout.height, {
              duration: STEP_MS,
              easing: Easing.inOut(Easing.cubic),
            });
          }}
        >
          {phase === 'email' ? (
            <ArrowField
              label={t('onboarding.email.label')}
              placeholder={t('onboarding.email.prompt')}
              value={email}
              onChangeText={setEmail}
              valid={emailValid}
              busy={busy}
              onSubmit={() => void submitEmail()}
              onFocus={() => setStepIndex(2)}
              inputRef={input}
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect={false}
            />
          ) : phase === 'invite' ? (
            <>
              <Text role="hint" tone="muted">
                {t('onboarding.invite.title')}
              </Text>
              <CodeInput
                key="invite-code"
                label={t('onboarding.invite.code')}
                value={inviteCode}
                onChangeText={typeInvite}
                outcome={outcome}
                onSettled={onOutcomeSettled}
                onFocus={() => setStepIndex(2)}
                inputRef={codeInput}
                alnum
              />
              <View style={styles.pasteRow}>
                <PasteAction label={t('onboarding.invite.paste')} onText={pasteInvite} />
              </View>
            </>
          ) : phase === 'code' ? (
            <>
              <View style={styles.codeHead}>
                <Text role="hint" tone="muted">
                  {t('onboarding.code.sentTo')} {email.trim()}
                </Text>
                <Button
                  label={t('onboarding.code.resend')}
                  variant="link"
                  disabled={busy}
                  onPress={() => void resendCode()}
                />
              </View>
              <CodeInput
                key="email-code"
                label={t('onboarding.code.label')}
                value={code}
                onChangeText={typeLogin}
                outcome={outcome}
                onSettled={onOutcomeSettled}
                onFocus={() => setStepIndex(2)}
                inputRef={codeInput}
              />
              <View style={styles.pasteRow}>
                <PasteAction label={t('onboarding.code.paste')} onText={pasteLogin} />
              </View>
            </>
          ) : phase === 'username' ? (
            <ArrowField
              label={t('onboarding.username.label')}
              placeholder={t('onboarding.username.prompt')}
              value={username}
              onChangeText={setUsernameText}
              valid={isUsernameShapeValid(username.trim())}
              busy={busy}
              onSubmit={() => void submitUsername()}
              onFocus={() => setStepIndex(2)}
              inputRef={input}
              autoCorrect={false}
            />
          ) : (
            <Button
              label={t('onboarding.email.label')}
              variant="primary"
              icon={Mail}
              onPress={enterEmail}
            />
          )}
          {error ? (
            <Text role="hint" tone="danger">
              {error}
            </Text>
          ) : null}
        </View>
      </Animated.View>
    </View>
  );
}

function PasteAction({ label, onText }: { label: string; onText: (text: string) => void }) {
  const { color } = useTheme();
  const reduced = useReducedMotion();
  if (isPasteButtonAvailable) {
    return (
      <ClipboardPasteButton
        acceptedContentTypes={['plain-text', 'url']}
        cornerStyle="capsule"
        backgroundColor={color.surface}
        foregroundColor={color.paper}
        style={styles.systemPaste}
        onPress={(data) => onText(data.type === 'text' ? data.text : '')}
      />
    );
  }
  const paste = () => {
    void readText().then(onText, () => onText(''));
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={paste}
      style={({ pressed }) => [
        styles.pastePill,
        { backgroundColor: color.surface, borderColor: color.line },
        pressed && !reduced ? PRESS : null,
      ]}
    >
      <ClipboardPaste size={16} color={color.accent} />
      <Text role="controlSm">{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    overflow: 'hidden',
  },
  photo: {
    position: 'absolute',
    overflow: 'hidden',
  },
  scrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(11,11,18,0.26)',
  },
  caption: {
    position: 'absolute',
    bottom: space.s6,
  },
  captionText: {
    textShadowColor: 'rgba(0,0,0,0.7)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 8,
  },
  brand: {
    position: 'absolute',
    top: 0,
    right: space.s4,
    bottom: 0,
    left: space.s4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandInner: {
    width: '100%',
    alignItems: 'center',
    gap: space.s3,
  },
  logo: {
    width: LOGO_SIZE,
    height: LOGO_SIZE,
  },
  status: {
    position: 'absolute',
    top: '100%',
    right: 0,
    left: 0,
    height: 24,
    marginTop: space.s5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusLine: {
    position: 'absolute',
    right: 0,
    left: 0,
    alignItems: 'center',
  },
  action: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    left: 0,
    overflow: 'hidden',
    zIndex: 2,
  },
  actionInner: {
    paddingHorizontal: space.s4,
    paddingTop: space.s3,
    gap: space.s3,
  },
  codeHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.s3,
  },
  pasteRow: {
    alignItems: 'center',
  },
  pastePill: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s2,
    paddingHorizontal: space.s3,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  systemPaste: {
    width: 136,
    height: 36,
  },
});
