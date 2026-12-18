import type { CapacitorConfig } from "@capacitor/cli";

// The Android (and later iOS) app wraps the static "app" build of this site (npm run build:app).
// Its pages load from https://localhost, which the game server allows.
const config: CapacitorConfig = {
  appId: "io.github.sheshant.taash",
  appName: "Taash",
  webDir: "out",
  backgroundColor: "#3a0c16",
  // Test builds only (TAASH_TEST=1): reach the game server on the developer's computer over USB.
  ...(process.env.TAASH_TEST === "1" ? { server: { cleartext: true }, android: { allowMixedContent: true } } : {}),
  plugins: {
    // Light status-bar icons on the dark table cloth.
    SystemBars: {
      style: "DARK",
    },
    FirebaseAuthentication: {
      // Sign in with the phone's Google account picker, then hand the token to the Firebase JS SDK.
      skipNativeAuth: true,
      providers: ["google.com"],
    },
  },
};

export default config;
