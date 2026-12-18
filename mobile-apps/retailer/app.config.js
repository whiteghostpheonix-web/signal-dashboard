const fs = require('node:fs');
const path = require('node:path');

const suppliedGoogleServices = process.env.GOOGLE_SERVICES_JSON || './google-services.json';
const googleServicesPath = path.isAbsolute(suppliedGoogleServices)
  ? suppliedGoogleServices
  : path.resolve(__dirname, suppliedGoogleServices);
const hasGoogleServices = fs.existsSync(googleServicesPath);

module.exports = {
  expo: {
    name: 'Signal Retailer',
    slug: 'signal-retailer-android',
    version: '1.0.0',
    orientation: 'portrait',
    userInterfaceStyle: 'dark',
    newArchEnabled: true,
    android: {
      package: 'ug.co.signal.electronics.retailer',
      versionCode: 1,
      ...(hasGoogleServices ? { googleServicesFile: googleServicesPath } : {}),
      permissions: ['android.permission.POST_NOTIFICATIONS']
    },
    plugins: [
      ['expo-notifications', { color: '#2563eb', defaultChannel: 'signal-retailer' }],
      ['expo-image-picker', { cameraPermission: 'Signal Retailer uses the camera to capture customer identity documents.', microphonePermission: false }],
      ['expo-camera', { cameraPermission: 'Signal Retailer uses the camera to scan device IMEI barcodes.', microphonePermission: false, recordAudioAndroid: false, barcodeScannerEnabled: true }],
      'expo-secure-store'
    ],
    extra: {
      eas: { projectId: 'fa635f75-1f73-4c36-9200-1ff9018fc769' },\n      apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL || 'https://device-finance-api.whiteghostpheonix.workers.dev'
    }
  }
};
