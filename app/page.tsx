"use client";

import { FormEvent, useMemo, useState } from "react";
import {
  Document,
  Image as PdfImage,
  Page,
  PDFDownloadLink,
  StyleSheet,
  Text,
  View,
} from "@react-pdf/renderer";

const API_KEY_STORAGE = "solarleader_google_api_key";
const HERO_IMAGE_URL =
  "https://images.unsplash.com/photo-1570129477492-45c003edd2be?auto=format&fit=crop&w=1400&q=85";
const SAMPLE_ADDRESSES = [
  "1600 Amphitheatre Pkwy, Mountain View, CA",
  "1 Apple Park Way, Cupertino, CA",
  "350 5th Ave, New York, NY",
];

type GeocodeResult = {
  formatted_address: string;
  geometry: {
    location: {
      lat: number;
      lng: number;
    };
  };
};

type RoofSegment = {
  pitchDegrees?: number;
  azimuthDegrees?: number;
  stats?: {
    areaMeters2?: number;
    sunshineQuantiles?: number[];
    groundAreaMeters2?: number;
  };
};

type SolarResponse = {
  name?: string;
  center?: {
    latitude: number;
    longitude: number;
  };
  boundingBox?: {
    sw: { latitude: number; longitude: number };
    ne: { latitude: number; longitude: number };
  };
  imageryDate?: {
    year: number;
    month: number;
    day: number;
  };
  imageryProcessedDate?: {
    year: number;
    month: number;
    day: number;
  };
  imageryQuality?: "HIGH" | "MEDIUM" | "LOW" | string;
  postalCode?: string;
  administrativeArea?: string;
  regionCode?: string;
  solarPotential?: {
    maxArrayPanelsCount?: number;
    maxArrayAreaMeters2?: number;
    maxSunshineHoursPerYear?: number;
    wholeRoofStats?: {
      areaMeters2?: number;
      groundAreaMeters2?: number;
      sunshineQuantiles?: number[];
    };
    buildingStats?: {
      areaMeters2?: number;
      groundAreaMeters2?: number;
    };
    roofSegmentStats?: RoofSegment[];
    solarPanelConfigs?: Array<{
      panelsCount?: number;
      yearlyEnergyDcKwh?: number;
    }>;
  };
};

type AnalysisResult = {
  address: string;
  lat: number;
  lng: number;
  solar: SolarResponse;
  metrics: RoofMetrics;
};

type RoofMetrics = {
  roofAreaSqFt: number;
  groundAreaSqFt: number;
  estimatedSquares: number;
  segmentCount: number;
  avgPitch: number;
  maxPitch: number;
  complexity: "Simple" | "Moderate" | "Complex" | "Steep / Complex";
  complexityMultiplier: number;
  lowEstimate: number;
  highEstimate: number;
  leadScore: number;
  leadLabel: string;
  solarUpsell: "Limited" | "Moderate" | "Strong";
  confidence: "Low" | "Medium" | "High";
  notes: string[];
};

function metersToSqFt(value = 0) {
  return value * 10.7639;
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value);
}

function formatNumber(value: number, digits = 0) {
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: digits,
  }).format(value);
}

function formatDate(date?: { year: number; month: number; day: number }) {
  if (!date) return "Not provided";
  return `${date.month}/${date.day}/${date.year}`;
}

function calculateMetrics(solar: SolarResponse): RoofMetrics {
  const potential = solar.solarPotential;
  const segments = potential?.roofSegmentStats ?? [];
  const roofAreaMeters =
    potential?.wholeRoofStats?.areaMeters2 ??
    potential?.buildingStats?.areaMeters2 ??
    potential?.maxArrayAreaMeters2 ??
    0;
  const groundAreaMeters =
    potential?.buildingStats?.groundAreaMeters2 ??
    potential?.wholeRoofStats?.groundAreaMeters2 ??
    0;
  const roofAreaSqFt = metersToSqFt(roofAreaMeters);
  const groundAreaSqFt = metersToSqFt(groundAreaMeters);
  const pitches = segments
    .map((segment) => segment.pitchDegrees)
    .filter((pitch): pitch is number => typeof pitch === "number");
  const avgPitch = pitches.length
    ? pitches.reduce((total, pitch) => total + pitch, 0) / pitches.length
    : 0;
  const maxPitch = pitches.length ? Math.max(...pitches) : 0;
  const segmentCount = segments.length;

  let complexity: RoofMetrics["complexity"] = "Simple";
  let complexityMultiplier = 1;
  if (segmentCount >= 12 || maxPitch >= 38) {
    complexity = "Steep / Complex";
    complexityMultiplier = 1.55;
  } else if (segmentCount >= 8 || maxPitch >= 30) {
    complexity = "Complex";
    complexityMultiplier = 1.35;
  } else if (segmentCount >= 5 || maxPitch >= 20) {
    complexity = "Moderate";
    complexityMultiplier = 1.15;
  }

  const estimatedSquares = roofAreaSqFt / 100;
  const lowEstimate = estimatedSquares * 450 * complexityMultiplier;
  const highEstimate = estimatedSquares * 750 * complexityMultiplier;

  const imageryQuality = solar.imageryQuality ?? "LOW";
  const confidence =
    imageryQuality === "HIGH" ? "High" : imageryQuality === "MEDIUM" ? "Medium" : "Low";
  const maxPanels = potential?.maxArrayPanelsCount ?? 0;
  const sunshine = potential?.maxSunshineHoursPerYear ?? 0;
  const solarUpsell =
    maxPanels >= 25 && sunshine >= 1200
      ? "Strong"
      : maxPanels >= 12 || sunshine >= 900
        ? "Moderate"
        : "Limited";

  const sizeScore = Math.min(35, Math.round((estimatedSquares / 35) * 35));
  const complexityScore =
    complexity === "Steep / Complex" ? 20 : complexity === "Complex" ? 17 : complexity === "Moderate" ? 13 : 8;
  const confidenceScore = confidence === "High" ? 15 : confidence === "Medium" ? 10 : 5;
  const solarScore = solarUpsell === "Strong" ? 20 : solarUpsell === "Moderate" ? 12 : 5;
  const completenessScore = roofAreaSqFt > 0 ? 10 : 3;
  const leadScore = Math.min(
    100,
    Math.max(0, sizeScore + complexityScore + confidenceScore + solarScore + completenessScore),
  );
  const leadLabel =
    leadScore >= 80
      ? "Priority lead"
      : leadScore >= 60
        ? "Good lead"
        : leadScore >= 40
          ? "Needs review"
          : "Low confidence";

  const notes = [
    roofAreaSqFt > 2500
      ? "Large estimated roof area suggests strong replacement revenue potential."
      : "Estimated roof area points to a smaller or mid-size roofing opportunity.",
    segmentCount >= 8
      ? "Multiple roof planes may increase labor complexity and inspection time."
      : "Roof geometry appears manageable based on the available segment data.",
    maxPitch >= 30
      ? "Steeper pitch may require a higher labor multiplier and extra safety review."
      : "Pitch does not appear to be the primary cost driver from the available data.",
    solarUpsell === "Strong"
      ? "Solar potential looks strong enough to support a solar or electrical upsell conversation."
      : "Solar upsell signal is present but should be verified during inspection.",
  ];

  return {
    roofAreaSqFt,
    groundAreaSqFt,
    estimatedSquares,
    segmentCount,
    avgPitch,
    maxPitch,
    complexity,
    complexityMultiplier,
    lowEstimate,
    highEstimate,
    leadScore,
    leadLabel,
    solarUpsell,
    confidence,
    notes,
  };
}

async function fetchJson<T>(url: string, label: string): Promise<T> {
  const response = await fetch(url);
  const payload = await response.json();

  if (!response.ok) {
    const message =
      payload?.error?.message ??
      `${label} failed with status ${response.status}. Check your API key and enabled APIs.`;
    throw new Error(message);
  }

  return payload as T;
}

export default function Home() {
  const initialKey =
    typeof window === "undefined" ? "" : window.localStorage.getItem(API_KEY_STORAGE) ?? "";
  const [apiKey, setApiKey] = useState(initialKey);
  const [draftKey, setDraftKey] = useState(initialKey);
  const [address, setAddress] = useState("");
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [activeView, setActiveView] = useState<"analyzer" | "report" | "settings">(
    initialKey ? "analyzer" : "settings",
  );

  const staticMapUrl = useMemo(() => {
    if (!result || !apiKey) return "";
    const params = new URLSearchParams({
      center: `${result.lat},${result.lng}`,
      zoom: "20",
      size: "900x520",
      scale: "2",
      maptype: "satellite",
      markers: `color:red|${result.lat},${result.lng}`,
      key: apiKey,
    });
    return `https://maps.googleapis.com/maps/api/staticmap?${params.toString()}`;
  }, [apiKey, result]);

  function saveApiKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = draftKey.trim();
    setApiKey(trimmed);
    window.localStorage.setItem(API_KEY_STORAGE, trimmed);
    setError("");
    if (trimmed) {
      setActiveView("analyzer");
    }
  }

  function clearApiKey() {
    window.localStorage.removeItem(API_KEY_STORAGE);
    setApiKey("");
    setDraftKey("");
    setResult(null);
    setActiveView("settings");
  }

  async function analyzeAddress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!apiKey) {
      setError("Add your Google API key before running an analysis.");
      return;
    }
    if (!address.trim()) {
      setError("Enter a property address to analyze.");
      return;
    }

    setIsLoading(true);
    setError("");
    setResult(null);
    setActiveView("analyzer");

    try {
      const geocodeParams = new URLSearchParams({
        address: address.trim(),
        key: apiKey,
      });
      const geocode = await fetchJson<{
        status: string;
        results: GeocodeResult[];
        error_message?: string;
      }>(`https://maps.googleapis.com/maps/api/geocode/json?${geocodeParams.toString()}`, "Geocoding");

      if (geocode.status !== "OK" || !geocode.results[0]) {
        throw new Error(geocode.error_message ?? "Address was not found. Try a fuller street address.");
      }

      const resolved = geocode.results[0];
      const { lat, lng } = resolved.geometry.location;
      const solarParams = new URLSearchParams({
        "location.latitude": String(lat),
        "location.longitude": String(lng),
        requiredQuality: "LOW",
        key: apiKey,
      });
      const solar = await fetchJson<SolarResponse>(
        `https://solar.googleapis.com/v1/buildingInsights:findClosest?${solarParams.toString()}`,
        "Solar API",
      );

      setResult({
        address: resolved.formatted_address,
        lat,
        lng,
        solar,
        metrics: calculateMetrics(solar),
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong while analyzing this address.");
    } finally {
      setIsLoading(false);
    }
  }

  const needsSetup = !apiKey;

  return (
    <main className="min-h-screen bg-[#eef1eb] text-[#13211c]">
      <section className="border-b border-black/10 bg-[#101c18] text-white">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-5 py-5 md:flex-row md:items-center md:justify-between md:px-8">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[#c6d96b]">SolarLeader</p>
            <h1 className="mt-1 text-3xl font-semibold tracking-normal text-white md:text-4xl">
              Roof lead intelligence for local contractors
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-white/68">
              Turn an address into roof measurements, job value, inspection notes, and a polished contractor report.
            </p>
          </div>
          <div className="flex gap-2 rounded-lg border border-white/15 bg-white/8 p-1 shadow-sm backdrop-blur">
            <button
              className={`rounded-md px-4 py-2 text-sm font-semibold transition ${
                activeView === "analyzer" ? "bg-white text-[#13211c]" : "text-white/72 hover:bg-white/10"
              }`}
              onClick={() => setActiveView(needsSetup ? "settings" : "analyzer")}
              type="button"
            >
              Analyzer
            </button>
            <button
              className={`rounded-md px-4 py-2 text-sm font-semibold transition ${
                activeView === "report" ? "bg-white text-[#13211c]" : "text-white/72 hover:bg-white/10"
              }`}
              disabled={!result}
              onClick={() => setActiveView("report")}
              type="button"
            >
              Report
            </button>
            <button
              className={`rounded-md px-4 py-2 text-sm font-semibold transition ${
                activeView === "settings" ? "bg-white text-[#13211c]" : "text-white/72 hover:bg-white/10"
              }`}
              onClick={() => setActiveView("settings")}
              type="button"
            >
              Settings
            </button>
          </div>
        </div>
      </section>

      {activeView === "settings" ? (
        <div className="mx-auto w-full max-w-7xl px-5 py-6 md:px-8">
          <SettingsView
            apiKey={apiKey}
            clearApiKey={clearApiKey}
            draftKey={draftKey}
            saveApiKey={saveApiKey}
            setDraftKey={setDraftKey}
          />
        </div>
      ) : (
        <div className="mx-auto grid w-full max-w-7xl gap-5 px-5 py-6 md:px-8 lg:grid-cols-[380px_1fr]">
          <aside className="space-y-5">
          <section className="rounded-lg border border-black/10 bg-white p-5 shadow-[0_18px_50px_rgba(19,33,28,0.08)]">
            <h2 className="text-lg font-semibold">Analyze property</h2>
            <p className="mt-1 text-sm leading-6 text-[#607068]">
              Enter an address to generate a lead score, roof estimate, and contractor report.
            </p>
            <form className="mt-4 space-y-3" onSubmit={analyzeAddress}>
              <label className="block text-sm font-semibold" htmlFor="address">
                Property address
              </label>
              <input
                className="h-11 w-full rounded-md border border-black/15 bg-[#fbfcf8] px-3 text-sm outline-none transition focus:border-[#7e9149] focus:ring-4 focus:ring-[#e0f2bf]"
                disabled={needsSetup}
                id="address"
                onChange={(event) => setAddress(event.target.value)}
                placeholder="123 Main St, City, ST"
                value={address}
              />
              <button
                className="h-11 w-full rounded-md bg-[#13211c] px-4 text-sm font-bold text-white transition hover:bg-[#22372f] disabled:cursor-not-allowed disabled:bg-[#9da79f]"
                disabled={needsSetup || isLoading}
                type="submit"
              >
                {isLoading ? "Analyzing roof..." : "Run roof analysis"}
              </button>
            </form>
            <div className="mt-4 flex flex-wrap gap-2">
              {SAMPLE_ADDRESSES.map((sample) => (
                <button
                  className="rounded-md border border-black/10 bg-[#fbfcf8] px-2.5 py-1.5 text-xs font-semibold text-[#425049] hover:bg-[#eef1eb]"
                  disabled={needsSetup}
                  key={sample}
                  onClick={() => setAddress(sample)}
                  type="button"
                >
                  {sample.split(",")[0]}
                </button>
              ))}
            </div>
            {error ? <p className="mt-4 rounded-md bg-[#ffe4df] p-3 text-sm font-medium text-[#912b1f]">{error}</p> : null}
          </section>
        </aside>

        <section className="min-h-[720px]">
          {activeView === "report" && result ? (
            <ReportView result={result} staticMapUrl={staticMapUrl} />
          ) : (
            <AnalyzerView result={result} staticMapUrl={staticMapUrl} needsSetup={needsSetup} />
          )}
        </section>
        </div>
      )}
    </main>
  );
}

function SettingsView({
  apiKey,
  clearApiKey,
  draftKey,
  saveApiKey,
  setDraftKey,
}: {
  apiKey: string;
  clearApiKey: () => void;
  draftKey: string;
  saveApiKey: (event: FormEvent<HTMLFormElement>) => void;
  setDraftKey: (value: string) => void;
}) {
  return (
    <section className="overflow-hidden rounded-lg border border-black/10 bg-white shadow-[0_24px_70px_rgba(19,33,28,0.12)]">
      <div className="grid min-h-[680px] lg:grid-cols-[0.95fr_1.05fr]">
        <div className="relative bg-[#13211c] p-8 text-white md:p-10">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            alt="Residential roof onboarding"
            className="absolute inset-0 h-full w-full object-cover opacity-42"
            src={HERO_IMAGE_URL}
          />
          <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(19,33,28,0.42),rgba(19,33,28,0.92))]" />
          <div className="relative flex h-full flex-col justify-between">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[#ddea94]">Onboarding</p>
              <h2 className="mt-4 max-w-md text-4xl font-semibold leading-tight">
                Connect Google once. Analyze roofs whenever you need.
              </h2>
              <p className="mt-5 max-w-md text-sm leading-7 text-white/72">
                Your key stays in this browser on localhost. After setup, the analyzer becomes the main workspace
                and this page is only here when you need to update or clear the key.
              </p>
            </div>

            <div className="mt-10 rounded-lg border border-white/18 bg-white/12 p-5 backdrop-blur">
              <p className="text-sm font-semibold uppercase tracking-[0.16em] text-[#ddea94]">Required APIs</p>
              <div className="mt-4 grid gap-3">
                {["Geocoding API", "Solar API", "Maps Static API"].map((item) => (
                  <div className="flex items-center justify-between rounded-md bg-white/10 px-3 py-2" key={item}>
                    <span className="text-sm font-medium">{item}</span>
                    <span className="rounded-md bg-[#ddea94] px-2 py-1 text-xs font-bold text-[#13211c]">
                      Enable
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="p-7 md:p-10">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[#7e9149]">Google API key</p>
              <h3 className="mt-3 text-3xl font-semibold">Local configuration</h3>
              <p className="mt-3 max-w-2xl text-sm leading-7 text-[#607068]">
                Use one Google Maps Platform key that is allowed to call Geocoding API, Solar API, and Maps Static API.
                No `.env` file is required for this prototype.
              </p>
            </div>
            <span className={`rounded-md px-2.5 py-1 text-xs font-bold ${apiKey ? "bg-[#e0f2bf] text-[#31521d]" : "bg-[#ffe4c7] text-[#7a3d00]"}`}>
              {apiKey ? "Connected" : "Needed"}
            </span>
          </div>

          <form className="mt-8 space-y-4" onSubmit={saveApiKey}>
            <label className="block text-sm font-semibold" htmlFor="api-key">
              Google API key
            </label>
            <input
              className="h-12 w-full rounded-md border border-black/15 bg-[#fbfcf8] px-3 text-sm outline-none transition focus:border-[#7e9149] focus:ring-4 focus:ring-[#e0f2bf]"
              id="api-key"
              onChange={(event) => setDraftKey(event.target.value)}
              placeholder="Paste your localhost-restricted key"
              type="password"
              value={draftKey}
            />
            <div className="flex flex-wrap gap-2">
              <button className="h-11 rounded-md bg-[#13211c] px-5 text-sm font-bold text-white hover:bg-[#22372f]" type="submit">
                Save and open analyzer
              </button>
              <button
                className="h-11 rounded-md border border-black/15 px-5 text-sm font-bold text-[#425049] hover:bg-black/5"
                onClick={clearApiKey}
                type="button"
              >
                Clear key
              </button>
            </div>
          </form>

          <div className="mt-8 grid gap-3 md:grid-cols-2">
            <div className="rounded-lg border border-black/10 bg-[#f8f4ea] p-4">
              <p className="font-semibold">Recommended restrictions</p>
              <p className="mt-2 text-sm leading-6 text-[#607068]">
                For localhost testing, allow `http://localhost:3000/*` and `http://127.0.0.1:3000/*`.
              </p>
            </div>
            <div className="rounded-lg border border-black/10 bg-[#f8f4ea] p-4">
              <p className="font-semibold">Where it is stored</p>
              <p className="mt-2 text-sm leading-6 text-[#607068]">
                The key is saved in browser localStorage under `solarleader_google_api_key`.
              </p>
            </div>
          </div>

          <div className="mt-5 rounded-lg border border-black/10 bg-[#fbfcf8] p-4">
            <p className="text-sm font-semibold">Troubleshooting</p>
            <p className="mt-2 text-sm leading-6 text-[#607068]">
              If analysis says an API is not activated, enable the API in Google Cloud Library first. Key
              restrictions only control what an already-enabled key may call.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function AnalyzerView({
  result,
  staticMapUrl,
  needsSetup,
}: {
  result: AnalysisResult | null;
  staticMapUrl: string;
  needsSetup: boolean;
}) {
  if (!result) {
    return (
      <div className="overflow-hidden rounded-lg border border-black/10 bg-white shadow-[0_24px_70px_rgba(19,33,28,0.12)]">
        <div className="grid min-h-[720px] lg:grid-cols-[1.15fr_0.85fr]">
          <div className="flex flex-col justify-between p-7 md:p-10">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[#7e9149]">
                {needsSetup ? "Setup required" : "Ready for first analysis"}
              </p>
              <h2 className="mt-4 max-w-2xl text-4xl font-semibold leading-tight md:text-5xl">
                Know the roof before your sales team makes the call.
              </h2>
              <p className="mt-5 max-w-xl text-base leading-7 text-[#607068]">
                Generate a roof lead snapshot with estimated roof size, job complexity, replacement range,
                data confidence, and solar upsell potential from a single address.
              </p>
            </div>

            <div className="mt-8 grid gap-3 md:grid-cols-3">
              <div className="rounded-lg border border-black/10 bg-[#f8f4ea] p-4">
                <p className="text-2xl font-semibold">60 sec</p>
                <p className="mt-1 text-sm leading-5 text-[#607068]">From address to sales-ready lead notes.</p>
              </div>
              <div className="rounded-lg border border-black/10 bg-[#f8f4ea] p-4">
                <p className="text-2xl font-semibold">$</p>
                <p className="mt-1 text-sm leading-5 text-[#607068]">Fast quote range based on squares and complexity.</p>
              </div>
              <div className="rounded-lg border border-black/10 bg-[#f8f4ea] p-4">
                <p className="text-2xl font-semibold">PDF</p>
                <p className="mt-1 text-sm leading-5 text-[#607068]">Download a clean contractor report.</p>
              </div>
            </div>
          </div>

          <div className="relative min-h-[360px] bg-[#13211c]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img alt="Premium roof inspection aerial" className="h-full min-h-[360px] w-full object-cover opacity-90" src={HERO_IMAGE_URL} />
            <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(19,33,28,0.05),rgba(19,33,28,0.68))]" />
            <div className="absolute bottom-6 left-6 right-6 rounded-lg border border-white/18 bg-white/12 p-5 text-white backdrop-blur">
              <p className="text-sm font-semibold uppercase tracking-[0.16em] text-[#ddea94]">Lead desk preview</p>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <div>
                  <p className="text-2xl font-semibold">82/100</p>
                  <p className="text-xs text-white/70">Priority lead</p>
                </div>
                <div>
                  <p className="text-2xl font-semibold">31.4</p>
                  <p className="text-xs text-white/70">Roofing squares</p>
                </div>
                <div>
                  <p className="text-2xl font-semibold">$18k+</p>
                  <p className="text-xs text-white/70">Likely job value</p>
                </div>
                <div>
                  <p className="text-2xl font-semibold">Strong</p>
                  <p className="text-xs text-white/70">Upsell signal</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const { metrics, solar } = result;
  return (
    <div className="space-y-5">
      <div className="overflow-hidden rounded-lg border border-black/10 bg-white shadow-[0_24px_70px_rgba(19,33,28,0.12)]">
        {staticMapUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img alt={`Satellite view of ${result.address}`} className="h-[360px] w-full object-cover" src={staticMapUrl} />
        ) : (
          <div className="grid h-[360px] place-items-center bg-[#dfe6dc] text-sm text-[#5e6a63]">Satellite preview unavailable</div>
        )}
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_320px]">
        <section className="rounded-lg border border-black/10 bg-white p-5 shadow-[0_18px_50px_rgba(19,33,28,0.08)]">
          <p className="text-sm font-semibold uppercase tracking-[0.16em] text-[#7e9149]">Lead summary</p>
          <h2 className="mt-2 text-2xl font-semibold">{result.address}</h2>
          <div className="mt-5 grid gap-3 md:grid-cols-2">
            <MetricCard label="Lead score" value={`${metrics.leadScore}/100`} detail={metrics.leadLabel} />
            <MetricCard label="Quote range" value={`${formatCurrency(metrics.lowEstimate)} - ${formatCurrency(metrics.highEstimate)}`} detail="Replacement estimate" />
            <MetricCard label="Roof size" value={`${formatNumber(metrics.roofAreaSqFt)} sq ft`} detail={`${formatNumber(metrics.estimatedSquares, 1)} squares`} />
            <MetricCard label="Complexity" value={metrics.complexity} detail={`${metrics.complexityMultiplier.toFixed(2)}x multiplier`} />
          </div>
        </section>

        <section className="rounded-lg border border-black/10 bg-[#13211c] p-5 text-white shadow-[0_18px_50px_rgba(19,33,28,0.16)]">
          <p className="text-sm font-semibold uppercase tracking-[0.16em] text-[#dcefc9]">Recommended action</p>
          <h3 className="mt-3 text-2xl font-semibold">{metrics.leadLabel}</h3>
          <p className="mt-3 text-sm leading-6 text-white/75">
            Call with a roof-size-first opener, confirm roof age and material, then book an inspection before quoting firm pricing.
          </p>
          <PdfButton result={result} staticMapUrl={staticMapUrl} />
        </section>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <InfoPanel
          title="Roof specs"
          items={[
            ["Roof segments", String(metrics.segmentCount || "Not provided")],
            ["Average pitch", `${formatNumber(metrics.avgPitch, 1)} deg`],
            ["Max pitch", `${formatNumber(metrics.maxPitch, 1)} deg`],
            ["Ground area", metrics.groundAreaSqFt ? `${formatNumber(metrics.groundAreaSqFt)} sq ft` : "Not provided"],
          ]}
        />
        <InfoPanel
          title="Solar upsell"
          items={[
            ["Signal", metrics.solarUpsell],
            ["Max panels", String(solar.solarPotential?.maxArrayPanelsCount ?? "Not provided")],
            ["Array area", solar.solarPotential?.maxArrayAreaMeters2 ? `${formatNumber(metersToSqFt(solar.solarPotential.maxArrayAreaMeters2))} sq ft` : "Not provided"],
            ["Sunshine", solar.solarPotential?.maxSunshineHoursPerYear ? `${formatNumber(solar.solarPotential.maxSunshineHoursPerYear)} hrs/year` : "Not provided"],
          ]}
        />
        <InfoPanel
          title="Data confidence"
          items={[
            ["Confidence", metrics.confidence],
            ["Imagery quality", solar.imageryQuality ?? "Not provided"],
            ["Imagery date", formatDate(solar.imageryDate)],
            ["Processed", formatDate(solar.imageryProcessedDate)],
          ]}
        />
      </div>

      <PropertyRecordPanel address={result.address} />

      <section className="rounded-lg border border-black/10 bg-white p-5 shadow-[0_18px_50px_rgba(19,33,28,0.08)]">
        <h3 className="text-lg font-semibold">Sales notes</h3>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {metrics.notes.map((note) => (
            <p className="rounded-md bg-[#f8f4ea] p-3 text-sm leading-6 text-[#425049]" key={note}>
              {note}
            </p>
          ))}
        </div>
      </section>
    </div>
  );
}

function ReportView({ result, staticMapUrl }: { result: AnalysisResult; staticMapUrl: string }) {
  const { metrics, solar } = result;
  return (
    <article className="rounded-lg border border-black/10 bg-white p-6 shadow-[0_24px_70px_rgba(19,33,28,0.12)] print:border-0 print:shadow-none">
      <div className="flex flex-col gap-4 border-b border-black/10 pb-5 md:flex-row md:items-start md:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[#7e9149]">SolarLeader roof report</p>
          <h2 className="mt-2 text-3xl font-semibold">{result.address}</h2>
          <p className="mt-2 text-sm text-[#5e6a63]">Preliminary contractor estimate. Verify measurements and condition on-site.</p>
        </div>
        <PdfButton result={result} staticMapUrl={staticMapUrl} variant="dark" />
      </div>

      {staticMapUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img alt={`Satellite view of ${result.address}`} className="mt-5 h-[300px] w-full rounded-lg object-cover" src={staticMapUrl} />
      ) : null}

      <div className="mt-5 grid gap-4 md:grid-cols-4">
        <MetricCard label="Lead score" value={`${metrics.leadScore}/100`} detail={metrics.leadLabel} />
        <MetricCard label="Estimate" value={`${formatCurrency(metrics.lowEstimate)} - ${formatCurrency(metrics.highEstimate)}`} detail="Replacement range" />
        <MetricCard label="Roof area" value={`${formatNumber(metrics.roofAreaSqFt)} sq ft`} detail={`${formatNumber(metrics.estimatedSquares, 1)} squares`} />
        <MetricCard label="Solar signal" value={metrics.solarUpsell} detail={`${solar.solarPotential?.maxArrayPanelsCount ?? 0} panel max`} />
      </div>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <InfoPanel
          title="Quote assumptions"
          items={[
            ["Base price", "$450 - $750 per square"],
            ["Complexity", metrics.complexity],
            ["Multiplier", `${metrics.complexityMultiplier.toFixed(2)}x`],
            ["Confidence", metrics.confidence],
          ]}
        />
        <InfoPanel
          title="Inspection checklist"
          items={[
            ["Confirm", "Roof age, material, and layers"],
            ["Check", "Access, trees, gutters, and flashing"],
            ["Verify", "Pitch and plane measurements"],
            ["Discuss", metrics.solarUpsell === "Strong" ? "Solar or electrical upsell" : "Repair vs replacement options"],
          ]}
        />
      </div>

      <div className="mt-5">
        <PropertyRecordPanel address={result.address} compact />
      </div>

      <section className="mt-5 rounded-lg bg-[#f6f3ed] p-5">
        <h3 className="text-lg font-semibold">Contractor notes</h3>
        <ul className="mt-3 space-y-2 text-sm leading-6 text-[#425049]">
          {metrics.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </section>
    </article>
  );
}

function MetricCard({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-black/10 bg-[#fbfcf8] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]">
      <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#7e9149]">{label}</p>
      <p className="mt-2 min-h-8 overflow-wrap-anywhere text-2xl font-semibold leading-tight text-[#16211d] md:text-[1.65rem]">
        {value}
      </p>
      <p className="mt-1 break-words text-sm leading-6 text-[#5e6a63]">{detail}</p>
    </div>
  );
}

function InfoPanel({ title, items }: { title: string; items: Array<[string, string]> }) {
  return (
    <section className="rounded-lg border border-black/10 bg-white p-5 shadow-[0_18px_50px_rgba(19,33,28,0.08)]">
      <h3 className="text-lg font-semibold">{title}</h3>
      <dl className="mt-4 space-y-3">
        {items.map(([label, value]) => (
          <div className="flex items-start justify-between gap-4 border-b border-black/5 pb-3 last:border-0 last:pb-0" key={label}>
            <dt className="text-sm text-[#5e6a63]">{label}</dt>
            <dd className="text-right text-sm font-semibold text-[#16211d]">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function PropertyRecordPanel({ address, compact = false }: { address: string; compact?: boolean }) {
  const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(`${address} county property appraiser`)}`;
  const items: Array<[string, string]> = [
    ["Owner name", "Property data API needed"],
    ["Mailing address", "Property data API needed"],
    ["Last sale date", "Property data API needed"],
    ["Ownership tenure", "Derived from last sale date"],
    ["Owner occupied", "Compare mailing and site address"],
    ["Assessed value", "County record or property data API"],
  ];

  return (
    <section className="rounded-lg border border-black/10 bg-[#fffaf1] p-5 shadow-[0_18px_50px_rgba(19,33,28,0.08)]">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.16em] text-[#7e9149]">Owner enrichment</p>
          <h3 className="mt-2 text-xl font-semibold">County property record lookup</h3>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-[#607068]">
            This panel is ready for owner and county property data. For now, use it as a placeholder for owner
            name, mailing address, sale date, ownership tenure, and owner-occupied signals.
          </p>
        </div>
        <a
          className="inline-flex h-11 items-center justify-center whitespace-nowrap rounded-md bg-[#13211c] px-5 text-sm font-bold text-white shadow-sm transition hover:bg-[#22372f]"
          href={searchUrl}
          rel="noreferrer"
          target="_blank"
        >
          Search records
        </a>
      </div>

      <div className={`mt-5 grid gap-3 ${compact ? "md:grid-cols-3" : "md:grid-cols-2 xl:grid-cols-3"}`}>
        {items.map(([label, value]) => (
          <div className="rounded-md border border-black/10 bg-white p-4" key={label}>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#7e9149]">{label}</p>
            <p className="mt-2 text-sm font-semibold leading-6 text-[#13211c]">{value}</p>
          </div>
        ))}
      </div>

      <div className="mt-4 rounded-md border border-black/10 bg-white p-4">
        <p className="text-sm font-semibold">Lead scoring idea</p>
        <p className="mt-2 text-sm leading-6 text-[#607068]">
          Once connected, ownership tenure can become a strong roofing signal. Example: owned 12+ years, older
          home, large roof, and owner-occupied status could increase priority for replacement outreach.
        </p>
      </div>
    </section>
  );
}

function PdfButton({
  result,
  staticMapUrl,
  variant = "light",
}: {
  result: AnalysisResult;
  staticMapUrl: string;
  variant?: "light" | "dark";
}) {
  const filename = `${result.address
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")}-roof-report.pdf`;
  const className =
    variant === "dark"
      ? "inline-flex h-11 min-w-[164px] items-center justify-center whitespace-nowrap rounded-md bg-[#16211d] px-5 text-sm font-bold text-white shadow-sm transition hover:bg-[#22372f] print:hidden"
      : "mt-5 inline-flex h-11 min-w-[164px] items-center justify-center whitespace-nowrap rounded-md bg-white px-5 text-sm font-bold text-[#16211d] shadow-sm transition hover:bg-[#f3f5ef]";

  return (
    <PDFDownloadLink
      className={className}
      document={<RoofReportPdf result={result} staticMapUrl={staticMapUrl} />}
      fileName={filename}
    >
      {({ loading }) => (loading ? "Preparing PDF..." : "Download PDF")}
    </PDFDownloadLink>
  );
}

function RoofReportPdf({ result, staticMapUrl }: { result: AnalysisResult; staticMapUrl: string }) {
  const { metrics, solar } = result;
  const generatedDate = new Date().toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  return (
    <Document author="SolarLeader" subject="Roof lead intelligence report" title={`Roof report - ${result.address}`}>
      <Page size="LETTER" style={pdfStyles.page}>
        <View style={pdfStyles.header}>
          <View>
            <Text style={pdfStyles.eyebrow}>SolarLeader Roof Intel</Text>
            <Text style={pdfStyles.title}>Contractor Roof Lead Report</Text>
            <Text style={pdfStyles.address}>{result.address}</Text>
          </View>
          <View style={pdfStyles.scoreBadge}>
            <Text style={pdfStyles.scoreLabel}>Lead Score</Text>
            <Text style={pdfStyles.scoreValue}>{metrics.leadScore}/100</Text>
            <Text style={pdfStyles.scoreText}>{metrics.leadLabel}</Text>
          </View>
        </View>

        <View style={pdfStyles.summaryBand}>
          <PdfMetric label="Quote range" value={`${formatCurrency(metrics.lowEstimate)} - ${formatCurrency(metrics.highEstimate)}`} />
          <PdfMetric label="Roof area" value={`${formatNumber(metrics.roofAreaSqFt)} sq ft`} />
          <PdfMetric label="Roofing squares" value={formatNumber(metrics.estimatedSquares, 1)} />
          <PdfMetric label="Complexity" value={metrics.complexity} />
        </View>

        {staticMapUrl ? <PdfImage src={staticMapUrl} style={pdfStyles.mapImage} /> : null}

        <View style={pdfStyles.grid}>
          <PdfSection
            title="Roof Specs"
            rows={[
              ["Roof segments", String(metrics.segmentCount || "Not provided")],
              ["Average pitch", `${formatNumber(metrics.avgPitch, 1)} deg`],
              ["Max pitch", `${formatNumber(metrics.maxPitch, 1)} deg`],
              ["Ground area", metrics.groundAreaSqFt ? `${formatNumber(metrics.groundAreaSqFt)} sq ft` : "Not provided"],
            ]}
          />
          <PdfSection
            title="Solar Upsell Signal"
            rows={[
              ["Signal", metrics.solarUpsell],
              ["Max panels", String(solar.solarPotential?.maxArrayPanelsCount ?? "Not provided")],
              [
                "Array area",
                solar.solarPotential?.maxArrayAreaMeters2
                  ? `${formatNumber(metersToSqFt(solar.solarPotential.maxArrayAreaMeters2))} sq ft`
                  : "Not provided",
              ],
              [
                "Sunshine",
                solar.solarPotential?.maxSunshineHoursPerYear
                  ? `${formatNumber(solar.solarPotential.maxSunshineHoursPerYear)} hrs/year`
                  : "Not provided",
              ],
            ]}
          />
        </View>

        <View style={pdfStyles.grid}>
          <PdfSection
            title="Quote Assumptions"
            rows={[
              ["Base price", "$450 - $750 per square"],
              ["Complexity multiplier", `${metrics.complexityMultiplier.toFixed(2)}x`],
              ["Imagery confidence", metrics.confidence],
              ["Imagery date", formatDate(solar.imageryDate)],
            ]}
          />
          <PdfSection
            title="Inspection Checklist"
            rows={[
              ["Confirm", "Roof age, material, and layers"],
              ["Check", "Access, trees, gutters, flashing"],
              ["Verify", "Pitch and plane measurements"],
              ["Discuss", metrics.solarUpsell === "Strong" ? "Solar or electrical upsell" : "Repair vs replacement options"],
            ]}
          />
        </View>

        <View style={pdfStyles.ownerBox}>
          <Text style={pdfStyles.sectionTitle}>Owner Enrichment - Coming Next</Text>
          <View style={pdfStyles.grid}>
            <PdfSection
              title="County Record Fields"
              rows={[
                ["Owner name", "Property data API needed"],
                ["Last sale date", "Property data API needed"],
                ["Tenure", "Derived from last sale date"],
              ]}
            />
            <PdfSection
              title="Lead Signals"
              rows={[
                ["Owner occupied", "Mailing/site address match"],
                ["Assessed value", "County record source"],
                ["Use case", "Prioritize replacement outreach"],
              ]}
            />
          </View>
        </View>

        <View style={pdfStyles.notesSection}>
          <Text style={pdfStyles.sectionTitle}>Contractor Notes</Text>
          {metrics.notes.map((note) => (
            <Text key={note} style={pdfStyles.note}>
              - {note}
            </Text>
          ))}
        </View>

        <View style={pdfStyles.footer}>
          <Text>Generated {generatedDate}</Text>
          <Text>Preliminary estimate only. Verify measurements and roof condition on-site.</Text>
        </View>
      </Page>
    </Document>
  );
}

function PdfMetric({ label, value }: { label: string; value: string }) {
  return (
    <View style={pdfStyles.metricBox}>
      <Text style={pdfStyles.metricLabel}>{label}</Text>
      <Text style={pdfStyles.metricValue}>{value}</Text>
    </View>
  );
}

function PdfSection({ title, rows }: { title: string; rows: Array<[string, string]> }) {
  return (
    <View style={pdfStyles.sectionBox}>
      <Text style={pdfStyles.sectionTitle}>{title}</Text>
      {rows.map(([label, value]) => (
        <View key={label} style={pdfStyles.row}>
          <Text style={pdfStyles.rowLabel}>{label}</Text>
          <Text style={pdfStyles.rowValue}>{value}</Text>
        </View>
      ))}
    </View>
  );
}

const pdfStyles = StyleSheet.create({
  page: {
    padding: 34,
    backgroundColor: "#f6f3ed",
    color: "#16211d",
    fontFamily: "Helvetica",
    fontSize: 10,
  },
  header: {
    backgroundColor: "#16211d",
    borderRadius: 10,
    color: "#ffffff",
    flexDirection: "row",
    justifyContent: "space-between",
    padding: 20,
  },
  eyebrow: {
    color: "#dcefc9",
    fontSize: 9,
    fontWeight: 700,
    letterSpacing: 1.8,
    textTransform: "uppercase",
  },
  title: {
    fontSize: 24,
    fontWeight: 700,
    marginTop: 8,
  },
  address: {
    color: "#e7eee8",
    fontSize: 11,
    marginTop: 8,
    maxWidth: 350,
  },
  scoreBadge: {
    alignItems: "center",
    backgroundColor: "#ffffff",
    borderRadius: 8,
    color: "#16211d",
    minWidth: 106,
    padding: 12,
  },
  scoreLabel: {
    color: "#6d7f42",
    fontSize: 8,
    fontWeight: 700,
    textTransform: "uppercase",
  },
  scoreValue: {
    fontSize: 24,
    fontWeight: 700,
    marginTop: 4,
  },
  scoreText: {
    color: "#425049",
    fontSize: 9,
    marginTop: 2,
  },
  summaryBand: {
    flexDirection: "row",
    gap: 8,
    marginTop: 12,
  },
  metricBox: {
    backgroundColor: "#ffffff",
    borderRadius: 8,
    flex: 1,
    minHeight: 58,
    padding: 10,
  },
  metricLabel: {
    color: "#6d7f42",
    fontSize: 8,
    fontWeight: 700,
    textTransform: "uppercase",
  },
  metricValue: {
    color: "#16211d",
    fontSize: 13,
    fontWeight: 700,
    marginTop: 7,
  },
  mapImage: {
    borderRadius: 8,
    height: 176,
    marginTop: 12,
    objectFit: "cover",
    width: "100%",
  },
  grid: {
    flexDirection: "row",
    gap: 12,
    marginTop: 12,
  },
  sectionBox: {
    backgroundColor: "#ffffff",
    borderRadius: 8,
    flex: 1,
    padding: 14,
  },
  sectionTitle: {
    color: "#16211d",
    fontSize: 13,
    fontWeight: 700,
    marginBottom: 8,
  },
  row: {
    borderBottomColor: "#e8e2d6",
    borderBottomWidth: 1,
    flexDirection: "row",
    justifyContent: "space-between",
    paddingBottom: 6,
    paddingTop: 6,
  },
  rowLabel: {
    color: "#5e6a63",
    fontSize: 9,
    maxWidth: 120,
  },
  rowValue: {
    color: "#16211d",
    fontSize: 9,
    fontWeight: 700,
    maxWidth: 150,
    textAlign: "right",
  },
  notesSection: {
    backgroundColor: "#fffaf1",
    borderRadius: 8,
    marginTop: 12,
    padding: 14,
  },
  ownerBox: {
    backgroundColor: "#fffaf1",
    borderRadius: 8,
    marginTop: 12,
    padding: 10,
  },
  note: {
    color: "#425049",
    fontSize: 10,
    lineHeight: 1.5,
    marginTop: 4,
  },
  footer: {
    color: "#6f776f",
    flexDirection: "row",
    fontSize: 8,
    justifyContent: "space-between",
    marginTop: 14,
  },
});
