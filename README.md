# Wayvora

**Smart motorcycle app for ride tracking, analytics and navigation.**

## 📲 Installation Guide

Wayvora is distributed as an Android APK.

1. Visit the [Releases](../../releases) section of this repository.
2. Open the latest release.
3. Download the `app-release.apk` file.
4. Open the downloaded APK on your Android device.
5. If prompted, allow your browser or file manager to install unknown apps.
6. Tap **Install** and launch Wayvora.

**Note:** Wayvora is currently distributed outside the Google Play Store. Only download APK files from this repository's official Releases page.

## 🚀 About Wayvora

Wayvora is a motorcycle-focused mobile application designed to make riding more measurable, organized and convenient.

It combines GPS-based ride tracking, detailed ride analytics, intelligent route planning and motorcycle management in one application.

## ✨ Features

### Ride Tracking
- GPS-based ride tracking.
- Background ride tracking.
- Live ride duration and speed monitoring.
- Ride history and detailed journey records.
- Real-time ride notification.

### Ride Analytics
- Distance and speed analytics.
- Average and top speed insights.
- Riding patterns and journey statistics.
- Personal ride records and comparisons.

### Smart Route Planning
- Location-based route planning.
- Destination search.
- Route distance and estimated travel time.
- Two-wheeler navigation through Google Maps.

### Explore
- Discover nearby fuel stations, food stops, viewpoints and repair shops.
- Interactive map with location-based discovery.
- Directions to nearby places.

### Fuel & Mileage Tracking
- Fuel refill history.
- Fuel expense tracking.
- Estimated mileage calculations.
- Fuel consumption and cost analytics.

### Maintenance & Repairs
- Maintenance and service records.
- Part replacement and repair history.
- Service expense tracking.
- Custom maintenance entries.

### Document Management
- Store important motorcycle documents.
- Upload and preview images and PDFs.
- Manage and access saved documents.

### Motorcycle Garage
- Personalized motorcycle profile.
- Vehicle information and management.

## 🛠️ Technology Stack

| Technology | Purpose |
|---|---|
| React Native | Mobile application development |
| Expo SDK | Development and native integration |
| TypeScript | Type-safe application logic |
| Expo Router | File-based navigation |
| SQLite | Local data storage |
| Expo Location | GPS and location services |
| Expo Task Manager | Background location tasks |
| React Native WebView | Interactive map integration |
| Leaflet | Map rendering |
| OpenStreetMap | Map data |
| Overpass API | Nearby places discovery |
| Kotlin | Native Android functionality |
| Gradle | Android build system |

## 🏗️ Development Setup

### Prerequisites
- Node.js
- npm
- Android Studio
- Android SDK and build tools

### Run Locally

Clone the repository:

```bash
git clone https://github.com/YOUR_USERNAME/wayvora.git
cd wayvora
```

Install dependencies:

```bash
npm install
```

Start the Expo development server:

```bash
npx expo start
```

For Android development:

```bash
npx expo run:android
```

**Note:** Wayvora includes native Android functionality. Use a development build with the required native modules rather than relying on Expo Go.

## 📦 Releases

Download the latest stable Android APK from the repository's [Releases](../../releases) page.

Each release includes its version number, update notes and downloadable APK.

## 📄 License

See the [LICENSE](LICENSE) file for licensing information.
