import fs from 'node:fs';
import path from 'node:path';

const targets = [
  {
    id: 'GORAKHPUR_DEC2024',
    cityId: 'GORAKHPUR',
    cityName: 'Gorakhpur',
    label: 'Gorakhpur Civil Lines Shaadi Night',
    date: '2024-12-18',
    hour: 22,
    lat: 26.7606,
    lon: 83.3732,
    recommendedFood: 'DAIRY_PANEER',
    recommendedDepth: 'MEDIUM',
    recommendedHours: 2.5,
    scenarioNote: 'Feels chilly at 10 PM in an outdoor wedding pandal, yet firmly inside the 4°C–60°C Danger Zone.',
  },
  {
    id: 'NEW_DELHI_DEC2024',
    cityId: 'NEW_DELHI',
    cityName: 'New Delhi',
    label: 'New Delhi Christmas Eve Reception',
    date: '2024-12-24',
    hour: 23,
    lat: 28.6139,
    lon: 77.209,
    recommendedFood: 'COOKED_RICE',
    recommendedDepth: 'DEEP',
    recommendedHours: 2.5,
    scenarioNote: 'Deep degchi pulao left out at 11 PM winter banquet risks heat-stable Bacillus cereus toxins.',
  },
  {
    id: 'LUCKNOW_DEC2025',
    cityId: 'LUCKNOW',
    cityName: 'Lucknow',
    label: 'Lucknow Gomti Nagar Winter Walima',
    date: '2025-12-20',
    hour: 21,
    lat: 26.8467,
    lon: 80.9462,
    recommendedFood: 'DAIRY_PANEER',
    recommendedDepth: 'SHALLOW',
    recommendedHours: 2.0,
    scenarioNote: 'Cool Awadh evening — borderline paneer batch blocked from elder care home by Cedar policy.',
  },
  {
    id: 'JAIPUR_NOV2024',
    cityId: 'JAIPUR',
    cityName: 'Jaipur',
    label: 'Jaipur Diwali / Wedding Afternoon (> 32°C)',
    date: '2024-11-01',
    hour: 14,
    lat: 26.9124,
    lon: 75.7873,
    recommendedFood: 'DAIRY_PANEER',
    recommendedDepth: 'MEDIUM',
    recommendedHours: 1.5,
    scenarioNote: 'Warm festive afternoon banquet (> 32°C / 90°F) triggering the USDA 1-Hour Rule (2.0× exposure rate).',
  },
  {
    id: 'MANALI_DEC2024',
    cityId: 'MANALI',
    cityName: 'Manali',
    label: 'Manali Late-December Subzero Night (< 4°C)',
    date: '2024-12-28',
    hour: 23,
    lat: 32.2396,
    lon: 77.1887,
    recommendedFood: 'DAIRY_PANEER',
    recommendedDepth: 'SHALLOW',
    recommendedHours: 3.0,
    scenarioNote: 'Genuine subzero Himalayan night (< 4°C) — naturally cold-held outside the Danger Zone.',
  },
];

async function main() {
  fs.mkdirSync('data', { recursive: true });
  const records = [];
  for (const t of targets) {
    const url =
      `https://archive-api.open-meteo.com/v1/archive?latitude=${t.lat}&longitude=${t.lon}` +
      `&start_date=${t.date}&end_date=${t.date}` +
      `&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m` +
      `&daily=temperature_2m_min,temperature_2m_max&timezone=Asia%2FKolkata`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${t.id}`);
    const data = await res.json();
    const idx = t.hour;
    records.push({
      id: t.id,
      cityId: t.cityId,
      cityName: t.cityName,
      label: t.label,
      date: t.date,
      localTime: data.hourly.time[idx],
      latitude: t.lat,
      longitude: t.lon,
      ambientTempC: data.hourly.temperature_2m[idx],
      relativeHumidityPct: data.hourly.relative_humidity_2m[idx],
      windSpeedKmh: data.hourly.wind_speed_10m[idx],
      dailyMinTempC: data.daily.temperature_2m_min[0],
      dailyMaxTempC: data.daily.temperature_2m_max[0],
      recommendedFood: t.recommendedFood,
      recommendedDepth: t.recommendedDepth,
      recommendedHours: t.recommendedHours,
      scenarioNote: t.scenarioNote,
      sourceUrl: url,
    });
  }

  const out = {
    source: 'Open-Meteo Historical Weather Archive API (ERA5 / IFS reanalysis)',
    fetchedAtIso: new Date().toISOString(),
    records,
  };
  const outPath = path.join('data', 'north_india_winter_history.json');
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
  console.log(`Saved ${records.length} historical archive records to ${outPath}`);
  for (const r of records) {
    console.log(`  - ${r.id}: ${r.localTime} | ${r.ambientTempC}°C (min ${r.dailyMinTempC}°C, max ${r.dailyMaxTempC}°C)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
