# SolarLeader Roof Intel

Day 17 of Savion's 100 Day AI Build Challenge.

SolarLeader is a local-first roofing lead intelligence prototype powered by Google Maps Platform and the Google Solar API. Enter a property address and the app estimates roof size, job complexity, replacement quote range, lead priority, and solar upsell potential.

## Screenshot

![screenshot](./public/screenshot.png)

## What it does

- Saves a Google API key locally in your browser
- Geocodes a property address
- Calls Google Solar API `buildingInsights:findClosest`
- Estimates roof area, roofing squares, pitch, segment count, and complexity
- Generates a preliminary replacement quote range
- Scores the lead for contractor follow-up
- Shows a satellite property snapshot with Google Static Maps
- Generates a polished PDF contractor report

## Stack

- Next.js 16
- React 19
- TypeScript
- Tailwind CSS
- React PDF
- Google Geocoding API
- Google Solar API
- Google Static Maps API

## Run locally

```bash
npm install
npm run dev
```

Open the local URL shown in your terminal, usually:

```text
http://localhost:3000
```

## Google API setup

Create or use a Google Cloud project with billing enabled. Enable these APIs:

- Geocoding API
- Solar API
- Maps Static API

Create an API key and restrict it for local development. For a local prototype, an HTTP referrer restriction such as the following is useful:

```text
http://localhost:3000/*
http://127.0.0.1:3000/*
```

Paste the key into the app's setup card. The key is stored only in browser `localStorage` under:

```text
solarleader_google_api_key
```

No `.env` file is required for this prototype.

## Notes and limitations

- The quote range is a preliminary estimate, not a binding contractor quote.
- Roof condition is not verified. The app surfaces geometry, imagery confidence, and inspection notes.
- Google Solar API coverage varies by country, region, and imagery quality.
- Browser-stored keys are convenient for localhost demos. For production, route API calls through a backend and protect keys server-side.

## Links

- Tracker: https://100dayaichallenge.com
