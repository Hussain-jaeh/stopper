// Dynamic config layered on top of app.json. Exposes the PostHog settings to the
// app at runtime through expo-constants (Constants.expoConfig.extra).
module.exports = ({ config }) => ({
  ...config,
  plugins: [...(config.plugins ?? []), 'expo-localization'],
  extra: {
    ...config.extra,
    posthogProjectToken: process.env.POSTHOG_PROJECT_TOKEN,
    posthogHost: process.env.POSTHOG_HOST || 'https://us.i.posthog.com',
  },
});
