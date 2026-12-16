import PostHog from 'posthog-react-native';
import Constants from 'expo-constants';

// Read the project token optionally from app.config.js extras and never construct PostHog
// with a placeholder token when POSTHOG_PROJECT_TOKEN is unset.
const rawProjectToken = Constants.expoConfig?.extra?.posthogProjectToken as string | undefined;
const token = rawProjectToken?.trim() || undefined;
const rawHost = Constants.expoConfig?.extra?.posthogHost as string | undefined;
const host = rawHost?.trim() || 'https://us.i.posthog.com';

if (!token && __DEV__) {
  console.error(
    'POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once POSTHOG_PROJECT_TOKEN is configured',
  );
}

/**
 * PostHog client for the app, or null when POSTHOG_PROJECT_TOKEN is unset.
 * Import it where needed and call it with optional chaining: `posthog?.capture(...)`.
 */
export const posthog: PostHog | null = token
  ? new PostHog(token, {
      host,
      captureAppLifecycleEvents: true,
      // SDK-native log capture (OTLP handled by the SDK). Only lines written through
      // `posthog.logger` are exported; the app's console output is not.
      logs: {
        serviceName: 'stopper-app',
        serviceVersion: Constants.expoConfig?.version,
        environment: __DEV__ ? 'development' : 'production',
      },
      // Global exception autocapture: uncaught JS errors and unhandled promise rejections.
      // Console capture is off because React logs render errors to console.error, which
      // would double-report the ones AppErrorBoundary already sends.
      errorTracking: {
        autocapture: {
          uncaughtExceptions: true,
          unhandledRejections: true,
          console: [],
        },
      },
    })
  : null;

if (posthog && __DEV__) {
  posthog.debug(true);
}

// Purpose-written log line: one per app launch. Buffered and flushed by the SDK in the
// background, so it never delays startup.
posthog?.logger.info('app session started');

/**
 * The Convex user id (the stable primary key) from a Convex Auth JWT. Its `sub` claim is
 * `<userId>|<sessionId>`. Returns null when there is no token or it cannot be read.
 */
export function userIdFromAuthToken(authToken: string | null | undefined): string | null {
  if (!authToken) return null;
  try {
    const payload = authToken.split('.')[1];
    if (!payload) return null;
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const sub = JSON.parse(atob(padded))?.sub;
    const userId = typeof sub === 'string' ? sub.split('|')[0] : '';
    return userId || null;
  } catch {
    return null;
  }
}

/**
 * Ties PostHog to the signed-in user. Call it whenever the authenticated user id changes:
 * a user id identifies (merging the anonymous history), null resets on sign-out. Switching
 * straight from one user to another (guest -> registered account) resets first so the two
 * people are not merged. The SDK persists identity, so this is a no-op when already current.
 */
let identifiedUserId: string | null = null;

export function syncPostHogIdentity(userId: string | null): void {
  if (!posthog) return;
  try {
    if (userId) {
      if (identifiedUserId === userId) return;
      if (posthog.getDistinctId() !== userId) {
        if (identifiedUserId) posthog.reset();
        posthog.identify(userId);
      }
      identifiedUserId = userId;
      posthog.logger.info('user identity synced');
    } else if (identifiedUserId) {
      posthog.reset();
      identifiedUserId = null;
      posthog.logger.info('user identity cleared after sign out');
    }
  } catch (e) {
    if (__DEV__) console.warn('[posthog] identity sync failed', e);
    posthog.logger.warn('user identity sync failed');
  }
}
