import PostHog from 'posthog-react-native';

export const posthog = new PostHog(
  process.env.EXPO_PUBLIC_POSTHOG_API_KEY ?? '',
  {
    host: 'https://us.i.posthog.com',
    disabled: __DEV__,
    // Session replay needs @posthog/react-native-plugin and a native build
    // (not Expo Go). Stopper shows private vault media and personal recovery
    // data, so keep every mask on: text, images and system photo pickers are
    // replaced with placeholders in recordings.
    enableSessionReplay: true,
    sessionReplayConfig: {
      maskAllTextInputs: true,
      maskAllImages: true,
      maskAllSandboxedViews: true,
      // Console logs can contain user data and error details.
      captureLog: false,
    },
  },
);
