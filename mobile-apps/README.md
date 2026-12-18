# Signal Electronics Android apps

This folder contains two separate Android applications. They are additive and do not modify the existing Admin or Retailer web portals.

- **Signal Admin** — uses the existing Admin email OTP/session API and existing admin dashboard endpoints.
- **Signal Retailer** — uses the existing Retailer email OTP/session API and existing retailer workflow endpoints; includes customer ID front/back camera capture, IMEI barcode scanning with checksum validation, application submission, commission withdrawal requests, and secure DPC provisioning QR generation after the backend confirms eligibility.
- Both apps use the production device-finance API and the existing D1-backed records. They do not create a second customer, device, plan, payment, or commission database.
- Android push notifications use native FCM device tokens. The API already stores Admin and Retailer tokens and sends FCM v1 messages using the existing Firebase service-account Worker secret.

## Firebase Android configuration

The backend sender is already configured for the Firebase project. Each Android app still needs its own Android app registration in that same Firebase project and its matching `google-services.json`.

The two Android client registrations supplied for Firebase project `signal-dpc` are now placed in each app folder as `google-services.json`. The file contains public client configuration for the matching Android package; it is not a Firebase service-account credential. The Expo app config automatically attaches it to the native Android build. Keep the Firebase service-account JSON only in the existing Cloudflare Worker secret; never copy it into either mobile app. Restrict the Firebase API key in Google Cloud to the APIs and Android package/SHA-1 fingerprints required by these apps.

The Firebase service-account JSON belongs only in the existing Cloudflare Worker secret; it must never be copied into either mobile app.

## Build

Build each app separately from its own directory with EAS Build:

```bash
cd mobile-apps/admin
npm install
npx expo install --check
npx eas build --platform android --profile preview
```

```bash
cd mobile-apps/retailer
npm install
npx expo install --check
npx eas build --platform android --profile preview
```

For production APK/AAB builds, use the `production` profile. Run `eas init` once in each app folder to create/link its EAS project, then keep the generated project ID in that app's Expo config. EAS CLI authentication and the relevant EAS project configuration must be supplied by the release environment. Remote push notifications require a development or release build; Expo Go on Android does not provide remote notification delivery. Do not run a production release until the Firebase Android file and EAS project configuration have been attached and the apps have been tested on real Android devices.

## API integration

API base URL defaults to `https://device-finance-api.whiteghostpheonix.workers.dev`. Override with `EXPO_PUBLIC_API_BASE_URL` only for a deliberate environment change.

Admin sign-in uses `/api/admin/request-otp`, `/api/admin/verify-otp`, `/api/admin/me`, and `/api/admin/logout`. Retailer sign-in uses `/api/retailer/request-otp`, `/api/retailer/verify-otp`, and `/api/retailer/logout`.

Push tokens are registered only after the user has authenticated:
- Admin: `POST /api/admin/push-token`
- Retailer: `POST /api/retailer/push-token`

The apps never approve payments, alter balances, or unlock devices automatically. Those remain server-authorized workflows.
