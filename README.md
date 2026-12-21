<p align="center">
  <img src="./assets/readme/hero.svg" width="100%" alt="MissingX — Offline-first Android home inventory, expiry alert, and missing-item tracker built on local SQLite">
</p>

<p align="center">
  <strong>Keep track of where everything lives at home, catch expiring food and medicine early, and log missing items before you forget—100% offline-first.</strong>
</p>

<p align="center">
  <strong>English</strong> | <a href="./README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="#core-workflows">Core Workflows</a> ·
  <a href="#offline-first--optional-sync">Offline &amp; Sync</a> ·
  <a href="#build-from-source">Build from Source</a> ·
  <a href="./docs/CLOUD_SYNC.md">Self-Hosted Sync Guide</a>
</p>

---

**MissingX** (`妈我东西呢`) is an offline-first Android and iOS home inventory app backed by local SQLite. Organize items across multiple properties and rooms, auto-calculate expiration dates from production dates and shelf life, set countdown reminders for misplaced items, export missing-item cards as PNG images, and optionally connect your own self-hosted backend for multi-device family sync.

## Core Workflows

<p align="center">
  <img src="./assets/readme/workflow.svg" width="100%" alt="Four daily MissingX workflows: Quick Entry with linked space wheels and auto shelf-life calculation, Expiry Alerts with 09:00 local digest, Find and Missing drafts with countdown reminders and PNG card export, and Audit Logs with 30-day trash recovery">
</p>

- **Spaces & Fast Logging**: Manage multiple properties and rooms with linked picker wheels, custom item types, custom units, batch move/retype/delete with quick undo, and camera/gallery photos.
- **Smart Shelf-Life & Local Alerts**: Enter a production date plus shelf life (days, months, or years) to compute expiry automatically, or mark items as non-expiring. Food warns 30 days ahead; medicine alerts on expiry with an optional 7-day advance warning. Local notifications schedule a daily 09:00 summary covering the next 60 days.
- **Temporary Find Drafts & Missing Cards**: Can't find something right now? Save a temporary find draft without inventing a fake room, set a day/hour/minute countdown reminder, and generate a clean PNG card of missing items to save or share.
- **Audit Trail & Recovery**: Inspect item-level edit history and a centralized room migration log, restore deleted items (along with deleted rooms) from the 30-day recycle bin, or export active inventory to CSV.

## Offline-First & Optional Sync

<p align="center">
  <img src="./assets/readme/offline-sync.svg" width="100%" alt="Architecture diagram comparing default 100% on-device SQLite mode with optional self-hosted family sync configured only via environment variables">
</p>

- **Default Mode (Zero Cloud)**: Leave `app/.env` empty (or omit it). All inventory, photos, reminders, find drafts, and logs stay strictly on your device with zero external requests.
- **Optional Self-Hosted Sync**: Want sync across phones, tablets, or family members? Deploy the included SQL schema (`cloud-setup.sql` + `supabase/migrations/`) to your own Supabase instance and supply your public `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. See [docs/CLOUD_SYNC.md](./docs/CLOUD_SYNC.md) for step-by-step setup.

## Build from Source

### Prerequisites

- Node.js 20+, JDK 17, and Android SDK 34
- For iOS: macOS, Xcode with an iOS SDK, and CocoaPods

### Local Web Preview (In-Memory)

```bash
cd app
npm ci
npm run dev
```

> Browser preview uses in-memory storage and resets on reload. Production persistence runs on Android and iOS.

### Build Android APK

1. Copy `app/.env.example` to `app/.env` (leave both values blank for pure offline mode, or fill in your own self-hosted backend credentials).
2. *(Optional)* Customize `appId` in `app/capacitor.config.ts` and `applicationId` in `app/android/app/build.gradle` if building under your own package identifier.
3. Build and sync the Android project:

```bash
cd app
npm ci
npm run sync
cd android
./gradlew assembleDebug
```

For a signed release build (`assembleRelease`), create `app/android/keystore.properties` (excluded from Git) with `storeFile`, `storePassword`, `keyAlias`, and `keyPassword`. Keep your signing keystore backed up separately—Android requires the same signing key for in-place upgrades.

### Build an unsigned iOS IPA

```bash
cd app
npm ci
npm run ipa
```

This writes `app/ios/App/output/MissingX-unsigned.ipa` (`Payload/App.app`, arm64, iphoneos). Sign it with your own Apple ID or certificate using Sideloadly, AltStore, or Xcode, then install it on your device. See [docs/IOS.md](./docs/IOS.md).

## License

Licensed under the [MIT License](./LICENSE). Third-party runtime license texts are preserved in [`app/licenses/`](./app/licenses/).
