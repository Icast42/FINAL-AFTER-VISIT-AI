// Real sun for the Furney site (New Braunfels, TX · 29.703 N, 98.124 W · America/Chicago with DST).
// sunPosition(): NOAA solar position algorithm (Meeus-based), ~0.01–0.5° accuracy for 1950–2050.
// createSun(): drives the app's DirectionalLight + HemisphereLight from a month / day / local clock time.
// Scene axes: x = east, z = south (plan Y), y = up.
import * as THREE from "three";

const RAD = Math.PI / 180, DEG = 180 / Math.PI;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (t) => t * t * (3 - 2 * t);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

/** True north measured clockwise from the top of the plan sheets. Sheet 2 survey bearings give 106.07°
 *  (S89°22'55"W, N61°47'50"E and S64°47'17"W lot lines all agree to 0.02°); the Strata landscape north arrow (L0.0/L1.0) reads ~107°.
 *  So the rear (pool) elevation faces WSW (az ≈ 254°) and the entry faces ENE (≈ 74°). */
export const NORTH_DEG = 106.07;

/** Solar azimuth (degrees clockwise from true north) and apparent altitude (degrees, refraction-corrected).
 *  Default location: the parcel, 29.8042 N, 98.1442 W (plan origin from the lidar registration, data/lidar.json
 *  registration.planOriginLatLon), replacing the generic New Braunfels point (29.703, −98.124). */
export function sunPosition(date, lat = 29.8042, lon = -98.1442) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const T = (jd - 2451545.0) / 36525;
  const L0 = (((280.46646 + T * (36000.76983 + T * 0.0003032)) % 360) + 360) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const Mr = M * RAD;
  const C = Math.sin(Mr) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(2 * Mr) * (0.019993 - 0.000101 * T) + Math.sin(3 * Mr) * 0.000289;
  const trueLong = L0 + C;
  const omega = 125.04 - 1934.136 * T;
  const lambda = trueLong - 0.00569 - 0.00478 * Math.sin(omega * RAD);
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * RAD);
  const decl = Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD));
  const y = Math.tan((eps * RAD) / 2) ** 2;
  const L0r = L0 * RAD;
  const eqTime = 4 * DEG * (y * Math.sin(2 * L0r) - 2 * e * Math.sin(Mr) + 4 * e * y * Math.sin(Mr) * Math.cos(2 * L0r) - 0.5 * y * y * Math.sin(4 * L0r) - 1.25 * e * e * Math.sin(2 * Mr)); // minutes
  const utcMin = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60 + date.getUTCMilliseconds() / 60000;
  const tst = (((utcMin + eqTime + 4 * lon) % 1440) + 1440) % 1440; // true solar time, minutes
  let ha = tst / 4 - 180; if (ha < -180) ha += 360;
  const latR = lat * RAD, haR = ha * RAD;
  const cosZ = clamp(Math.sin(latR) * Math.sin(decl) + Math.cos(latR) * Math.cos(decl) * Math.cos(haR), -1, 1);
  const zen = Math.acos(cosZ) * DEG;
  let alt = 90 - zen;
  // atmospheric refraction (NOAA approximation)
  if (alt > -0.575) {
    const te = Math.tan(alt * RAD);
    let r;
    if (alt > 85) r = 0;
    else if (alt > 5) r = 58.1 / te - 0.07 / te ** 3 + 0.000086 / te ** 5;
    else r = 1735 + alt * (-518.2 + alt * (103.4 + alt * (-12.79 + alt * 0.711)));
    alt += r / 3600;
  } else alt += -20.774 / Math.tan(alt * RAD) / 3600;
  const az = ((Math.atan2(Math.sin(haR), Math.cos(haR) * Math.sin(latR) - Math.tan(decl) * Math.cos(latR)) * DEG + 180) % 360 + 360) % 360;
  return { azimuthDeg: az, altitudeDeg: alt };
}

// US daylight saving: 2nd Sunday of March 02:00 → 1st Sunday of November 02:00 (local clock time).
function nthSunday(year, month0, n) { const d = new Date(Date.UTC(year, month0, 1)); const first = (7 - d.getUTCDay()) % 7 + 1; return first + (n - 1) * 7; }
export function isCentralDST(year, month, day, hour) {
  if (month < 3 || month > 11) return false;
  if (month > 3 && month < 11) return true;
  if (month === 3) { const s = nthSunday(year, 2, 2); return day > s || (day === s && hour >= 2); }
  const s = nthSunday(year, 10, 1); return day < s || (day === s && hour < 2);
}
/** JS Date for a local New Braunfels clock time. */
export function localDate(year, month, day, hour) {
  const off = isCentralDST(year, month, day, hour) ? 5 : 6; // hours behind UTC
  return new Date(Date.UTC(year, month - 1, day) + (hour + off) * 3600000);
}
function clockLabel(hour) {
  let h = Math.floor(hour), m = Math.round((hour - h) * 60);
  if (m === 60) { h += 1; m = 0; }
  const ap = h >= 12 && h < 24 ? "PM" : "AM", h12 = ((h + 11) % 12) + 1;
  return `${h12}:${String(m).padStart(2, "0")} ${ap}`;
}

/**
 * Drive a DirectionalLight + HemisphereLight from date/time.
 * set({ month 1–12, hour decimal local clock time (5–21), day = 21, year = current }) ; get() → { azimuthDeg, altitudeDeg, label }
 */
export function createSun({ light, hemi, center = [-25, 0, 0], radius = 320, requestRender = () => {}, intensity = 2.1, hemiDay = 0.55, hemiNight = 0.18 } = {}) {
  const base = light ? light.color.clone() : new THREE.Color(0xfff1dc);
  const warm = new THREE.Color(0xffb070);
  const c = new THREE.Vector3(...center);
  let state = { azimuthDeg: 0, altitudeDeg: 0, label: "" };
  function set({ month = 6, hour = 12, day = 21, year = new Date().getFullYear() } = {}) {
    month = clamp(Math.round(month), 1, 12);
    const dim = new Date(Date.UTC(year, month, 0)).getUTCDate();
    day = clamp(Math.round(day), 1, dim);
    hour = clamp(hour, 0, 23.99);
    const date = localDate(year, month, day, hour);
    const { azimuthDeg, altitudeDeg } = sunPosition(date);
    const az = azimuthDeg * RAD, alt = altitudeDeg * RAD;
    // true north in plan coordinates (x right, y down the sheet): NORTH_DEG clockwise from the top of the sheet
    const nr = NORTH_DEG * RAD, Nx = Math.sin(nr), Ny = -Math.cos(nr), Ex = -Ny, Ey = Nx;
    const h = Math.cos(alt), dx = (Nx * Math.cos(az) + Ex * Math.sin(az)) * h, dy = (Ny * Math.cos(az) + Ey * Math.sin(az)) * h;
    const dir = new THREE.Vector3(dx, Math.sin(alt), dy);
    if (light) {
      light.position.copy(c).addScaledVector(dir, radius);
      light.target.position.copy(c);
      light.target.updateMatrixWorld();
      const k = altitudeDeg < -2 ? 0 : smooth(clamp((altitudeDeg + 2) / 22, 0, 1));
      light.intensity = intensity * k;
      const w = clamp((12 - altitudeDeg) / 14, 0, 1);
      light.color.copy(base).lerp(warm, w);
    }
    if (hemi) hemi.intensity = hemiNight + (hemiDay - hemiNight) * smooth(clamp((altitudeDeg + 6) / 26, 0, 1));
    const dst = isCentralDST(year, month, day, hour);
    const comp = COMPASS[Math.round(azimuthDeg / 45) % 8];
    state = {
      azimuthDeg, altitudeDeg,
      label: `${MONTHS[month - 1]} ${day} · ${clockLabel(hour)} ${dst ? "CDT" : "CST"} · ${altitudeDeg < -0.8 ? "sun below horizon" : `sun ${Math.round(altitudeDeg)}° alt, az ${Math.round(azimuthDeg)}° (${comp})`}`,
    };
    requestRender();
    return state;
  }
  return { set, get: () => ({ ...state }) };
}
