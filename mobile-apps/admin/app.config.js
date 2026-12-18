const fs = require('node:fs');
const path = require('node:path');

const suppliedGoogleServices = process.env.GOOGLE_SERVICES_JSON || './google-services.json';
const googleServicesPath = path.isAbsolute(suppliedGoogleServices)
  ? suppliedGoogleServices
  : path.resolve(__dirname, suppliedGoogleServices);
const hasGoogleServices = fs.existsSync(googleServicesPath);

module.exports = {
  expo: {
    name: 'Signal Admin',
    slug: 'signal-admin-android',
    version: '1.0.0',
    orientation: 'portrait',
    userInterfaceStyle: 'dark',
    newArchEnabled: true,
    android: {
      package: 'ug.co.signal.electronics.admin',
      versionCode: 1,
      ...(hasGoogleServices ? { googleServicesFile: googleServicesPath } : {}),
      permissions: ['android.permission.POST_NOTIFICATIONS']
    },
    plugins: [
      ['expo-notifications', { color: '#2563eb', defaultChannel: 'signal-admin' }],
      'expo-secure-store'
    ],
    extra: {
      eas: { projectId: 'c4ab1107-366e-420e-941d-5c77a23e566b' },\n      apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL || 'https://device-finance-api.whiteghostpheonix.workers.dev'
    }
  }
};
