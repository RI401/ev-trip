// Bundled by esbuild into www/cap-bridge.js. Exposes the native plugins to index.html as window.EVCap,
// only when running inside the Android app. In a normal browser nothing is defined and the web code paths run.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { BleClient } from '@capacitor-community/bluetooth-le';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { LocalNotifications } from '@capacitor/local-notifications';

const BackgroundGeolocation = registerPlugin('BackgroundGeolocation');

if (Capacitor.isNativePlatform()) {
  window.EVCap = { Capacitor, BleClient, BackgroundGeolocation, Filesystem, Directory, Encoding, Share, LocalNotifications };
}
