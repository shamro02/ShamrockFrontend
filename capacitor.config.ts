import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Shamrock Spins — Android app (Capacitor), loaded from the server.
 *
 * The app does NOT carry the website or the games: it opens TEXAS_SERVER_URL full screen, and the
 * lobby, login and every game (code + art) come from that server. Upload a new website build → the
 * app shows it the next time it starts; no new APK is needed. Capacitor injects its native bridge
 * into the server's pages, so the native features (landscape, full screen, Back button, splash —
 * src/native/NativeAppBridge.tsx) keep working. Links to any other site open in the phone's browser.
 *
 * TEXAS_SERVER_URL (set it when running `npx cap sync android`, see ANDROID_APP.md):
 *   - default: the live website https://gamefront.dexacode.online (what players get)
 *   - testing against this PC: TEXAS_SERVER_URL=http://<PC's Wi-Fi IP>:5173 (`npm run dev`)
 * A plain-http address is allowed only for testing; release builds must use https.
 *
 * appId is the Play Store package name — PERMANENT once the app is first uploaded. Confirm it before
 * the first release.
 */
const DEFAULT_SERVER_URL = "https://gamefront.dexacode.online";
const serverUrl = (process.env.TEXAS_SERVER_URL || DEFAULT_SERVER_URL).replace(/\/+$/, "");
const insecure = serverUrl.startsWith("http://");

/**
 * The app's only local files (`native-shell/`, regenerated on every `cap` command, git-ignored): the
 * "can't reach the server" screen Android shows when the server URL fails to load (no internet,
 * server down), with a Retry button back to the server.
 */
function writeNativeShell(dir: string) {
  mkdirSync(dir, { recursive: true });
  const offline = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>Shamrock Spins</title>
<style>
  html,body{margin:0;height:100%;background:#050a1e;color:#fff;font-family:system-ui,sans-serif}
  body{display:flex;align-items:center;justify-content:center;text-align:center;padding:16px;box-sizing:border-box}
  h1{margin:0 0 8px;font-size:22px;color:#facc15}
  p{margin:0 0 20px;font-size:15px;color:#cbd5e1;max-width:420px}
  button{border:0;border-radius:999px;padding:12px 32px;font-size:16px;font-weight:700;color:#050a1e;
    background:linear-gradient(#fde047,#eab308);cursor:pointer}
  button:disabled{opacity:.6}
</style></head>
<body><main>
  <h1>Can't connect</h1>
  <p>Shamrock Spins needs an internet connection. Check your Wi-Fi or mobile data and try again.</p>
  <button id="retry">Retry</button>
</main>
<script>
  var url = ${JSON.stringify(serverUrl + "/")};
  var btn = document.getElementById("retry");
  btn.onclick = function () { btn.disabled = true; btn.textContent = "Connecting…"; location.href = url; };
  // come back on its own once the connection returns
  window.addEventListener("online", function () { location.href = url; });
</script>
</body></html>
`;
  writeFileSync(path.join(dir, "offline.html"), offline);
  // required by Capacitor as the web folder's entry; never shown while server.url is set
  writeFileSync(path.join(dir, "index.html"), offline);
}

const WEB_DIR = "native-shell";
writeNativeShell(path.resolve(WEB_DIR));

const config: CapacitorConfig = {
  appId: "com.texas.app",
  appName: "Shamrock Spins",
  webDir: WEB_DIR,
  backgroundColor: "#050a1e",
  server: {
    url: serverUrl,
    // plain http only for a test server (the PC); never in a release with an https site
    cleartext: insecure,
    errorPath: "offline.html",
  },
  android: {
    // Chrome DevTools (chrome://inspect) can attach while testing against a non-https server only
    webContentsDebuggingEnabled: insecure,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 3000,
      launchAutoHide: true,
      backgroundColor: "#050a1e",
      showSpinner: false,
    },
    SystemBars: {
      insetsHandling: "css",
    },
  },
};

export default config;
