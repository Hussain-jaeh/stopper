
import { useState, useCallback } from 'react';
import { View, StyleSheet, Alert, Platform } from 'react-native';
import { useAuthActions } from '@convex-dev/auth/react';
import * as WebBrowser from 'expo-web-browser';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Linking from 'expo-linking';
import { colors } from '../theme/tokens';
import { posthog } from '../lib/posthog';
import { AuthState, freshAuthState } from './state';
import { AuthLandingScreen } from './screens/AuthLandingScreen';
import { SignUpScreen } from './screens/SignUpScreen';
import { VerifyScreen } from './screens/VerifyScreen';
import { SignInScreen } from './screens/SignInScreen';
import { ForgotPasswordScreen } from './screens/ForgotPasswordScreen';
import { AuthSuccessScreen } from './screens/AuthSuccessScreen';

type AuthRoute = 'landing' | 'signup' | 'verify' | 'signin' | 'forgot' | 'success';

interface AuthFlowProps {
  initialRoute?: AuthRoute;
  onAuthenticated?: (state: AuthState) => void;
  /**
   * When false, the guest option is hidden — used when an existing guest is
   * upgrading to a real account and only registration makes sense.
   */
  allowGuest?: boolean;
  /**
   * Back out without registering. Present only when this flow was entered
   * from inside the app (the upgrade path) — a guest who changes their mind
   * must be able to return to what they were doing.
   */
  onCancel?: () => void;
}

export function AuthFlow({ initialRoute = 'landing', onAuthenticated, allowGuest = true, onCancel }: AuthFlowProps) {
  const { signIn } = useAuthActions();
  const [route, setRoute] = useState<AuthRoute>(initialRoute);
  const [state, setStateRaw] = useState<AuthState>(freshAuthState);
  const [loading, setLoading] = useState(false);
  const [signInError, setSignInError] = useState<string | undefined>();
  const [signUpError, setSignUpError] = useState<string | undefined>();
  const [verifyError, setVerifyError] = useState<string | undefined>();
  const [resetError, setResetError] = useState<string | undefined>();

  const setState = useCallback((patch: Partial<AuthState>) => {
    setStateRaw(prev => ({ ...prev, ...patch }));
  }, []);

  const go = (r: AuthRoute) => setRoute(r);
  const finish = () => onAuthenticated?.(state);

  const withLoading = async (fn: () => Promise<void>) => {
    setLoading(true);
    try { await fn(); } finally { setLoading(false); }
  };

  const friendlyError = (msg: string, context: 'signIn' | 'signUp' | 'verify' | 'reset') => {
    if (msg.includes('InvalidAccountId')) return 'No account found with that email. Try signing up.';
    if (msg.includes('InvalidSecret')) return 'Incorrect password. Please try again.';
    if (msg.includes('TooManyFailedAttempts')) return 'Too many failed attempts. Please wait a moment.';
    if (msg.includes('AccountAlreadyExists') || msg.includes('already')) return 'An account with this email already exists. Try signing in.';
    if (context === 'verify') return 'Invalid or expired code. Please try again.';
    if (context === 'reset') return 'Could not send reset link. Check your email address.';
    if (context === 'signUp') return 'Sign up failed. Please try again.';
    return 'Something went wrong. Please try again.';
  };

  const handleSignUp = () => withLoading(async () => {
    setSignUpError(undefined);
    try {
      await signIn('password', { flow: 'signUp', email: state.email, password: state.password });
      posthog?.capture('user_signed_up', { method: 'password' });
      go('success');
    } catch (e: any) {
      setSignUpError(friendlyError(e?.message ?? '', 'signUp'));
    }
  });

  const handleVerify = () => withLoading(async () => {
    setVerifyError(undefined);
    try {
      await signIn('password', { flow: 'email-verification', email: state.email, code: state.otp });
      go('success');
    } catch (e: any) {
      setVerifyError(friendlyError(e?.message ?? '', 'verify'));
    }
  });

  const handleSignIn = () => withLoading(async () => {
    setSignInError(undefined);
    try {
      await signIn('password', { flow: 'signIn', email: state.email, password: state.password });
      posthog?.capture('user_signed_in', { method: 'password' });
      go('success');
    } catch (e: any) {
      setSignInError(friendlyError(e?.message ?? '', 'signIn'));
    }
  });

  const handleGoogle = () => withLoading(async () => {
    const callbackUrl = Linking.createURL('/');
    try {
      const result = await signIn('google', { redirectTo: callbackUrl });
      if (!result.redirect) {
        console.warn('[auth/google] no redirect returned', result);
        Alert.alert('Google sign in failed', 'Could not start Google sign in. Please try again.');
        return;
      }
      const browserResult = await WebBrowser.openAuthSessionAsync(
        result.redirect.toString(),
        callbackUrl,
      );
      // Previously every branch below returned silently, so a half-finished
      // sign-in looked identical to a successful one: the sheet closed, the
      // session was never exchanged, and the user stayed a guest.
      if (browserResult.type === 'cancel' || browserResult.type === 'dismiss') return;
      if (browserResult.type !== 'success') {
        console.warn('[auth/google] browser result', browserResult.type);
        Alert.alert('Google sign in failed', 'The sign-in window closed before finishing.');
        return;
      }
      const parsed = Linking.parse(browserResult.url);
      const code = parsed.queryParams?.code as string | undefined;
      if (!code) {
        console.warn('[auth/google] no code on callback url', browserResult.url);
        Alert.alert('Google sign in failed', 'Google did not return a sign-in code.');
        return;
      }
      await (signIn as Function)(undefined, { code });
      posthog?.capture('user_signed_in', { method: 'google' });
      go('success');
    } catch (e: any) {
      console.warn('[auth/google] threw', e?.message, e);
      Alert.alert('Google sign in failed', e?.message ?? 'Please try again.');
    }
  });

  const handleApple = () => withLoading(async () => {
    try {
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
      });
      if (!credential.identityToken) throw new Error('No identity token from Apple');
      const given = credential.fullName?.givenName ?? '';
      const family = credential.fullName?.familyName ?? '';
      const appleDisplayName = [given, family].filter(Boolean).join(' ');
      if (appleDisplayName) setState({ displayName: appleDisplayName });
      await signIn('apple', { identityToken: credential.identityToken });
      posthog?.capture('user_signed_in', { method: 'apple' });
      go('success');
    } catch (e: any) {
      if (e.code === 'ERR_REQUEST_CANCELED') return;
      Alert.alert('Apple sign in failed', e?.message ?? 'Please try again.');
    }
  });

  // Guest mode: an anonymous session, no personal information collected.
  // Everything except the community works; the user can register later from
  // Profile > Create an account without losing anything.
  const handleContinueAsGuest = () => withLoading(async () => {
    try {
      await signIn('anonymous');
      posthog?.capture('guest_session_started');
      onAuthenticated?.(state);
    } catch (e: any) {
      Alert.alert('Could not continue', e?.message ?? 'Please try again.');
    }
  });

  const handleReset = async () => {
    setResetError(undefined);
    await withLoading(async () => {
      try {
        await signIn('password', { flow: 'reset', email: state.email });
      } catch (e: any) {
        setResetError(friendlyError(e?.message ?? '', 'reset'));
        throw e;
      }
    });
  };

  switch (route) {
    case 'landing':
      return (
        <View style={styles.fill}>
          <AuthLandingScreen
            onApple={Platform.OS === 'ios' ? handleApple : undefined}
            onGoogle={handleGoogle}
            onEmail={() => go('signup')}
            onSignIn={() => go('signin')}
            onContinueAsGuest={allowGuest ? handleContinueAsGuest : undefined}
            onCancel={onCancel}
            loading={loading}
          />
        </View>
      );
    case 'signup':
      return (
        <View style={styles.fill}>
          <SignUpScreen
            state={state} setState={setState}
            onBack={() => { setSignUpError(undefined); go('landing'); }}
            onNext={() => handleSignUp()}
            onSignIn={() => { setSignUpError(undefined); go('signin'); }}
            error={signUpError}
            loading={loading}
          />
        </View>
      );
    case 'verify':
      return (
        <View style={styles.fill}>
          <VerifyScreen
            state={state} setState={setState}
            onBack={() => { setVerifyError(undefined); go('signup'); }}
            onVerified={() => handleVerify()}
            error={verifyError}
            loading={loading}
          />
        </View>
      );
    case 'signin':
      return (
        <View style={styles.fill}>
          <SignInScreen
            state={state} setState={setState}
            onBack={() => { setSignInError(undefined); go('landing'); }}
            onSignedIn={() => handleSignIn()}
            onForgot={() => { setSignInError(undefined); go('forgot'); }}
            onApple={Platform.OS === 'ios' ? handleApple : undefined}
            onGoogle={handleGoogle}
            loading={loading}
            error={signInError}
          />
        </View>
      );
    case 'forgot':
      return (
        <View style={styles.fill}>
          <ForgotPasswordScreen
            state={state} setState={setState}
            onBack={() => { setResetError(undefined); go('signin'); }}
            onDone={() => go('signin')}
            onSendReset={handleReset}
            error={resetError}
            loading={loading}
          />
        </View>
      );
    case 'success':
      return (
        <View style={styles.fill}>
          <AuthSuccessScreen onEnter={finish} />
        </View>
      );
    default:
      return null;
  }
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.bg },
});
