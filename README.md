# EV Trip: Wausau → Metamora

## 👉 [Open the app](https://ri401.github.io/ev-trip/)

On iPhone, open the link in **Safari**, tap **Share**, then tap **Add to Home Screen**.

A live charging planner for a winter drive in a 2022 Ioniq 5 RWD Long Range on I-39. It's an installable web app (PWA) that works offline once loaded.

- `index.html` holds the whole app. The model sits between `/*ENGINE-START*/` and `/*ENGINE-END*/`, and the OBD parser between `/*OBDPARSE-START*/` and `/*OBDPARSE-END*/`.
- `test/engine.test.js` runs those blocks in Node: `node test/engine.test.js`.
- `test/ui.test.js` and `test/obd-sim.test.js` run the whole page in jsdom (`npm i jsdom` first).
- Return trip: the **Back to Wausau** switch reverses the route and chargers.
- Exact start and destination addresses are typed into the app and saved only on the phone (localStorage). They are never in this repo.

## Android app
`android-app/` wraps the same `index.html` in a Capacitor Android app (package `io.github.ri401.evtrip`). The Android app adds:
- native Bluetooth LE for the OBD dongle,
- GPS that keeps tracking with the screen off (while tracking, a notification shows),
- CSV export through the Android share sheet.

Build on Linux with the JDK 21, Node and Android SDK 36 in `~/android-build`:
```
export JAVA_HOME=~/android-build/jdk ANDROID_HOME=~/android-build/sdk PATH=~/android-build/node/bin:$PATH
cd android-app && npm install && npm run sync && cd android && ./gradlew assembleDebug
# → android/app/build/outputs/apk/debug/app-debug.apk
```
`npm run sync` copies the current root `index.html` into the app, so rebuild after every web change. `test/android-sim.test.js` checks the Android code paths with simulated plugins.

## Model assumptions to check
- **Charge curve:** the 12 kW values are spaced evenly over 0–100% SOC (about 9.1% apart).
- **Cold derate:** the 7 values are spaced evenly over −10…25 °C (about 5.8 °C apart).
- **Pack temperature:** every stop starts at the pack temp you enter, so heat from an earlier stop is not carried over.
- **Route:** the points between the anchor miles (32, 105, 137, 170, 228, 328) are approximate coordinates, used only for GPS snapping. The last leg into Metamora, from I-39 via Benson and Roanoke, is an assumed route.

## Charger verification
- **Checked in the US DOE station database (AFDC) on 2026-11-29:**
  - Plover Kwik Trip #202 (4 × 400 kW, $0.52/kWh, last confirmed 2026-04-14).
  - Rochelle Pilot / EVgo (4 × 350 kW, last confirmed 2026-11-28).
- **Unverified:**
  - Rochelle Pilot price, and all prices except Janesville (about $0.33/kWh, from earlier notes) and Plover.
  - The Peoria-area EA site.
  - Status of Janesville, Madison and Morton. The DOE lookup hit its rate limit before checking them.
- **OBD PIDs** come from the community OVMS v3 `vehicle_hyundai_ioniq5` code. A first live read on this car gave plausible values: display SOC 80%, BMS SOC 78.5%, 764.6 V, pack 3–4 °C, SOH 93.8%. The speed PID is still unconfirmed while driving.
