const firebaseConfig = {
  apiKey: "AIzaSyBjzIRBZPjaMkZWubzl8otg6KYjPGKm5lI",
  authDomain: "signal-electronics-finance.firebaseapp.com",
  projectId: "signal-electronics-finance",
  storageBucket: "signal-electronics-finance.firebasestorage.app",
  messagingSenderId: "302251261564",
  appId: "1:302251261564:web:d119d3fd0c886aa318d3f9",
  measurementId: "G-HJDLMPGXK3"
};
const vapidKey = "BAurW1Kw7Mcqxa4_SkOXZJyNAWoCRHI1uun_S8pDEqau_KWp7sO6Hgu9xNIFaRfJIu25oK00Kzvli834WXpS88";

let messagingPromise;
async function getMessagingClient() {
  if (!messagingPromise) messagingPromise = (async () => {
    const [{ initializeApp, getApps }, { getMessaging }] = await Promise.all([
      import(/* @vite-ignore */ "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js"),
      import(/* @vite-ignore */ "https://www.gstatic.com/firebasejs/11.10.0/firebase-messaging.js")
    ]);
    const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
    return getMessaging(app);
  })();
  return messagingPromise;
}

export async function enableFirebasePush({ token, endpoint, apiBase }) {
  if (!("Notification" in window) || !("serviceWorker" in navigator)) {
    throw new Error("This browser does not support web push notifications.");
  }
  if (!token) throw new Error("Sign in before enabling notifications.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Notification permission was not granted.");
  const registration = await navigator.serviceWorker.ready;
  const messaging = await getMessagingClient();
  const { getToken } = await import(/* @vite-ignore */ "https://www.gstatic.com/firebasejs/11.10.0/firebase-messaging.js");
  const fcmToken = await getToken(messaging, { vapidKey, serviceWorkerRegistration: registration });
  if (!fcmToken) throw new Error("Firebase did not return a device token.");
  const response = await fetch(apiBase + endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({ fcm_token: fcmToken })
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "Could not register this device for notifications.");
  return { fcmToken, messaging };
}

export async function listenForForegroundMessages(callback) {
  const messaging = await getMessagingClient();
  const { onMessage } = await import(/* @vite-ignore */ "https://www.gstatic.com/firebasejs/11.10.0/firebase-messaging.js");
  return onMessage(messaging, callback);
}
