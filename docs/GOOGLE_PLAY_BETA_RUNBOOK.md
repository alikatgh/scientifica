# Scientifica Android — Google Play Closed Testing (`alpha`) Beta Runbook

Follows the exact same Android Cloud Build Factory + Google Groups + Closed Testing (`alpha`) playbook used for **Дьулус (Julus)** and **Jours**.

## Artifact & Signing Identity (Verified Local-Only Keystore)

- **Package ID:** `com.aulenor.scientifica`
- **Target / Compile SDK:** `36` (Android 16 — Play-compliant) · `minSdk = 26`
- **Version:** `7.1.0` (`versionCode = 21`)
- **Signed Release Bundle:** `~/Downloads/scientifica-7.1.0-v21-signed.aab`
- **Local Upload Keystore (gitignored, chmod 600, never uploaded to cloud):** `android/scientifica-upload.jks` + `android/release-keystore.properties`
- **Upload Key Certificate Fingerprint:**
  - Owner: `CN=Scientifica Android Upload, OU=Scientifica, O=Aulenor LLC, L=San Francisco, ST=CA, C=US`
  - SHA-1: `13:BD:6F:98:D8:39:81:00:56:22:3B:4D:53:40:EF:23:A6:5D:A3:64`
  - SHA-256: `9B:F1:A9:7C:BD:0F:B3:38:69:C7:D2:37:48:6F:B4:8D:51:D3:66:83:81:95:AE:84:85:1F:C5:42:58:3F:46:61`
- **Store Graphics Ready:**
  - App Icon (`512×512` PNG): `android/store-assets/play-icon-512.png`
  - Feature Graphic (`1024×500` PNG): `android/store-assets/feature-graphic-1024x500.png`
- **Public Tester Onboarding Page (Live):** `https://scientifica.aulenor.com/testers.html`

---

## One-Time Google Play Console & Google Group Setup (`Profile 2` — `albert.chromium@gmail.com`)

Google Play's Android Publisher API does not permit creating a brand-new app record or Google Group over REST. Complete these 4 steps once (takes ~3 minutes):

1. **Create Google Testers Group:**
   - Open [groups.google.com](https://groups.google.com) in `Profile 2` (`albert.chromium@gmail.com`).
   - Create group **`scientifica-android-testers`** (`scientifica-android-testers@googlegroups.com`), allow *"Anyone on the web can join"* (same setting as `sakha-suola-testers` / `jours-android-testers`).
2. **Create App in Google Play Console:**
   - Open [play.google.com/console](https://play.google.com/console) in `Profile 2` (`albert.chromium@gmail.com`).
   - Click **Create app** → Name: **`Scientifica`** → Default language: **English (United States)** → **App** → **Free**.
   - Complete **App content** (Privacy Policy: `https://scientifica.aulenor.com/privacy.html`, Ads: No, App access: All functionality available without login, Target audience: 18+ / 13+, Data Safety: No data collected or shared, Content rating IARC: Reference/Education).
   - Upload `android/store-assets/play-icon-512.png` and `android/store-assets/feature-graphic-1024x500.png` in **Main store listing**.
3. **Upload First `.aab` to Closed Testing (`alpha`) & Attach Google Group:**
   - Go to **Test and release → Testing → Closed testing → Closed testing - Alpha** (`alpha` track — NEVER stop on `internal`).
   - Under **Testers → Google Groups**, add **`scientifica-android-testers@googlegroups.com`**.
   - Click **Create new release** → upload **`~/Downloads/scientifica-7.1.0-v21-signed.aab`** → paste release notes → **Save → Next → Send for review**.
4. **Grant Automated Uploader Access (1-time, enables 1-command future pushes):**
   - Go to **Users and permissions → Invite new users** (or edit existing user `play-uploader@android-build-factory-ac.iam.gserviceaccount.com`).
   - Under **App permissions**, add **`Scientifica`** with **`Releases → Release to testing tracks`** (never Production or Account Admin) and Save.

---

## Every Future Android Beta Push (1 Command, `$0.00` Cloud Build)

Once the one-time setup above is complete, every future Android beta update builds, tests (`28/28` JUnit + shared golden vectors), signs locally, and publishes directly to **Closed Testing (`alpha`)** in a single command:

```bash
./scripts/release_android_beta.sh --upload-play \
  --notes "Your en-US release notes (<= 500 chars)"
```

Or upload an already-signed `.aab` directly:

```bash
python3 /Users/s_avelova/Documents/projects/Days/scripts/upload_play_aab.py \
  --package com.aulenor.scientifica \
  --aab ~/Downloads/scientifica-7.1.0-v21-signed.aab \
  --track alpha \
  --notes "Scientifica Android Beta v7.1.0: Native PDF Pro Studio, Cross-Device Sync (scientifica://sync), PRISMA 2020, SHA-256 Lab Notebook & 500+ offline tools."
```
