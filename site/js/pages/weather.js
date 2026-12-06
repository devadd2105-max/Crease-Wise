// Optional forecast from Open-Meteo (CC BY 4.0), fetched only when asked for.
import { h, card, note, table } from '../ui.js';

// Approximate city-centre coordinates, not surveyed ground locations.
export const CITY = {
  'Abu Dhabi': [24.45, 54.38], Ahmedabad: [23.02, 72.57], Bengaluru: [12.97, 77.59], Bloemfontein: [-29.12, 26.21], 'Cape Town': [-33.93, 18.42],
  Centurion: [-25.86, 28.19], Chennai: [13.08, 80.27], Cuttack: [20.46, 85.88], Delhi: [28.61, 77.21], Dharamsala: [32.22, 76.32],
  'Dubai International Cricket Stadium': [25.2, 55.27], Durban: [-29.86, 31.02], 'East London': [-33.02, 27.91], Guwahati: [26.14, 91.74],
  Hyderabad: [17.39, 78.49], Indore: [22.72, 75.86], Jaipur: [26.91, 75.79], Johannesburg: [-26.2, 28.05], Kanpur: [26.45, 80.33], Kimberley: [-28.73, 24.76],
  Kochi: [9.93, 76.27], Kolkata: [22.57, 88.36], Lucknow: [26.85, 80.95], Mohali: [30.7, 76.72], Mumbai: [19.08, 72.88], Nagpur: [21.15, 79.09],
  'Navi Mumbai': [19.03, 73.03], 'New Chandigarh': [30.8, 76.72], 'Port Elizabeth': [-33.96, 25.6], Pune: [18.52, 73.86], Raipur: [21.25, 81.63],
  Rajkot: [22.3, 70.8], Ranchi: [23.34, 85.31], 'Sharjah Cricket Stadium': [25.35, 55.39], Visakhapatnam: [17.69, 83.22],
};

export function weatherCard(venue) {
  const at = CITY[venue.city];
  if (!at) return null;
  const out = h('div');
  const button = h('button', { onclick: async () => {
    button.disabled = true;
    out.replaceChildren(note('Fetching…'));
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${at[0]}&longitude=${at[1]}&hourly=temperature_2m,relative_humidity_2m,dew_point_2m,precipitation_probability,wind_speed_10m&forecast_days=2&timezone=auto`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const d = (await res.json()).hourly;
      const rows = d.time.map((t, i) => ({ t: t.replace('T', ' '), temp: d.temperature_2m[i], hum: d.relative_humidity_2m[i], dew: d.dew_point_2m[i], rain: d.precipitation_probability[i], wind: d.wind_speed_10m[i] }))
        .filter((r) => /(16|18|20|22):00/.test(r.t));
      out.replaceChildren(table([{ key: 't', label: 'Local time' }, { key: 'temp', label: '°C', num: true }, { key: 'hum', label: 'Humidity %', num: true }, { key: 'dew', label: 'Dew point °C', num: true }, { key: 'rain', label: 'Rain chance %', num: true }, { key: 'wind', label: 'Wind km/h', num: true }], rows),
        note(`Forecast for ${new Date().toLocaleDateString('en-GB')} and the next day, from Open-Meteo, for approximate city coordinates (${at.join(', ')}). It is not a reading taken at the ground.`));
    } catch (err) {
      out.replaceChildren(note(`Could not get the forecast (${err.message}).`));
      button.disabled = false;
    }
  } }, 'Load forecast');
  return card('Weather near the ground', button, out, note('Loading sends these coordinates to ', h('a', { href: 'https://open-meteo.com/', target: '_blank', rel: 'noopener' }, 'Open-Meteo'), '.'));
}
