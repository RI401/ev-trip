# EV Trip: Wausau → Metamora

## 👉 [Open the app](https://ri401.github.io/ev-trip/)

On iPhone, open the link in **Safari**, tap **Share**, then tap **Add to Home Screen**.

A live charging planner for a winter drive in a 2022 Ioniq 5 RWD Long Range on I-39. It's an installable web app (PWA) that works offline once loaded.

- `index.html` holds the whole app. The model sits between `/*ENGINE-START*/` and `/*ENGINE-END*/`, and the OBD parser between `/*OBDPARSE-START*/` and `/*OBDPARSE-END*/`.
- `test/engine.test.js` runs those blocks in Node: `node test/engine.test.js`.
- `test/ui.test.js` and `test/obd-sim.test.js` run the whole page in jsdom (`npm i jsdom` first).
- Return trip: the **Back to Wausau** switch reverses the route and chargers.
- Exact start and destination addresses are typed into the app and saved only on the phone (localStorage). They are never in this repo.

## Model assumptions to check
- **Charge curve:** the 12 kW values are spaced evenly over 0–100% SOC (about 9.1% apart).
- **Cold derate:** the 7 values are spaced evenly over −10…25 °C (about 5.8 °C apart).
- **Pack temperature:** every stop starts at the pack temp you enter, so heat from an earlier stop is not carried over.
- **Route:** the points between the anchor miles (32, 105, 137, 170, 228, 328) are approximate coordinates, used only for GPS snapping. The last leg into Metamora, from I-39 via Benson and Roanoke, is an assumed route.

## Unverified
- Rochelle Pilot (EVgo/GM) status and price.
- The Peoria-area EA site.
- All prices except Janesville (about $0.33/kWh, from earlier notes).
- OBD PIDs. They come from the community OVMS v3 `vehicle_hyundai_ioniq5` code and have not been checked on this car. The speed PID is marked "??" even in OVMS.
