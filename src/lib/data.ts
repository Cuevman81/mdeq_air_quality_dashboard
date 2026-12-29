export interface ParsedAirQualityData {
    allData: AQIDataPoint[];
    parameters: string[];
    parameterData: Record<string, AQIDataPoint[]>;
    // Which AQI monitors should have reported this hour, and whether they did.
    // Undefined when AirNow's hourly AQI file, which lists them, wasn't available.
    monitors?: MonitorStatus[];
}

export interface MonitorStatus {
    siteName: string;
    parameter: string;
    reporting: boolean;
}

export interface StatewideSummary {
    maxAQI: number | null;      // null when no monitor has an AQI
    hotspotSites: string[];
    category: string;           // 'Unknown' when no monitor has an AQI
    color: string;
    textColor: string;
    parameter: string;
    estimated: boolean;
    monitors?: MonitorStatus[];
    ozoneSeason: boolean;
    limited: boolean;           // too few monitors reported to call the whole state Good
}

export interface TrendDataPoint {
    date: string;
    area: string;
    parameter: string;
    units: string;
    value: number;
    aqi: number;
}

export interface ForecastItem {
    DateForecast: string;
    ParameterName: string;
    AQI: number;
    Category: {
        Number: number;
        Name: string;
    };
    Discussion?: string;
}

export interface AQICategory {
    max: number;
    category: string;
    color: string;
    textColor: string; // readable on `color`
    health: string;
}

export const CONFIG = {
    sites: {
        'CLEVELAND': { lat: 33.7508, lng: -90.7342 },
        'GPORT YC': { lat: 30.3901, lng: -89.0497 },
        'Hattiesburg': { lat: 31.3240, lng: -89.2922 },
        'HERNANDO': { lat: 34.8206, lng: -89.9878 },
        'Hinds CC': { lat: 32.3467, lng: -90.2258 },
        'MERIDIAN': { lat: 32.3643, lng: -88.7314 },
        'Jackson NCORE': { lat: 32.3290, lng: -90.1827 },
        'PASCAGOULA': { lat: 30.3781, lng: -88.5339 },
        'TUPELOAP': { lat: 34.2648, lng: -88.7668 },
        'WAVELAND': { lat: 30.3009, lng: -89.3960 },
    },
    // Ozone monitors other than Jackson's NCore site run in ozone season only. AirNow's files
    // still mark them as measuring ozone in winter, so don't report them as missing then.
    ozoneSeasonMonths: [3, 4, 5, 6, 7, 8, 9, 10],
    yearRoundOzoneSites: ['Jackson NCORE'],
    // Below this share of expected monitors, a "Good" reading isn't called good statewide
    minCoverageForAllClear: 0.75,
    // The six AQI categories, for any pollutant once its AQI is known; the only place their colors
    // and wording are set. Colors: AQI Technical Assistance Document (EPA-403/B-26-003) Table 2.
    // Health text: https://www.airnow.gov/aqi/aqi-basics/
    aqiCategories: [
        { max: 50, category: 'Good', color: '#00e400', textColor: '#000', health: 'Air quality is satisfactory, and air pollution poses little or no risk.' },
        { max: 100, category: 'Moderate', color: '#ffff00', textColor: '#000', health: 'Air quality is acceptable. However, there may be a risk for some people, particularly those who are unusually sensitive to air pollution.' },
        { max: 150, category: 'Unhealthy for Sensitive Groups', color: '#ff7e00', textColor: '#000', health: 'Members of sensitive groups may experience health effects. The general public is less likely to be affected.' },
        { max: 200, category: 'Unhealthy', color: '#ff0000', textColor: '#fff', health: 'Some members of the general public may experience health effects; members of sensitive groups may experience more serious health effects.' },
        { max: 300, category: 'Very Unhealthy', color: '#8f3f97', textColor: '#fff', health: 'Health alert: The risk of health effects is increased for everyone.' },
        { max: Infinity, category: 'Hazardous', color: '#7e0023', textColor: '#fff', health: 'Health warning of emergency conditions: everyone is more likely to be affected.' }
    ] as AQICategory[]
};

export const OZONE_SEASON_NOTE = "Ozone season runs March 1 – October 31. Outside the season, MDEQ's only running ozone monitor is Jackson NCORE.";

// Gray, for anything without an AQI
export const NO_AQI_COLOR = '#94a3b8';

export interface AQIDataPoint {
    siteName: string;
    parameter: string;
    units: string;
    value: number | null; // null: AirNow has an AQI from recent hours, but no reading this hour
    aqi: string;
    aqiCategory: string;
    location: { lat: number; lng: number } | null;
    date?: string;
    time?: string;
    aqsId?: string;
    observedAt?: string;     // ISO UTC start of the observation hour
    aqiEstimated?: boolean;  // true while AirNow's own AQI for this hour isn't published yet
}

// One site's line in AirNow's hourly AQI file
export interface NowCastSite {
    siteName: string;
    aqis: Record<string, number>; // by parameter name, as in HourlyData
    measures: string[];           // the parameters an active MDEQ site is set up to measure
}

const AQS_MISSISSIPPI = /^(840)?28\d{7}$/; // state code 28, optionally after the 840 country code
const NOWCAST_UNITS: Record<string, string> = { 'OZONE': 'PPB', 'PM2.5': 'UG/M3', 'PM10': 'UG/M3', 'NO2': 'PPB' };

export class DataService {
    // We no longer use a static cache for the anchor to ensure we always try for the freshest data first

    static calculateAQI(parameter: string, value: number): number {
        const cleanParam = parameter.split('-')[0].toUpperCase();
        
        let breakpoints: { cLow: number, cHigh: number, iLow: number, iHigh: number }[] = [];
        
        if (cleanParam === 'PM2.5' || cleanParam === 'PM25') {
            breakpoints = [
                { cLow: 0.0, cHigh: 9.0, iLow: 0, iHigh: 50 },
                { cLow: 9.1, cHigh: 35.4, iLow: 51, iHigh: 100 },
                { cLow: 35.5, cHigh: 55.4, iLow: 101, iHigh: 150 },
                { cLow: 55.5, cHigh: 125.4, iLow: 151, iHigh: 200 },
                { cLow: 125.5, cHigh: 225.4, iLow: 201, iHigh: 300 },
                { cLow: 225.5, cHigh: 325.4, iLow: 301, iHigh: 500 }
            ];
        } else if (cleanParam === 'OZONE' || cleanParam === 'O3') {
            breakpoints = [
                { cLow: 0, cHigh: 54, iLow: 0, iHigh: 50 },
                { cLow: 55, cHigh: 70, iLow: 51, iHigh: 100 },
                { cLow: 71, cHigh: 85, iLow: 101, iHigh: 150 },
                { cLow: 86, cHigh: 105, iLow: 151, iHigh: 200 },
                { cLow: 106, cHigh: 200, iLow: 201, iHigh: 300 },
                { cLow: 201, cHigh: 600, iLow: 301, iHigh: 500 }
            ];
        } else if (cleanParam === 'PM10') {
            breakpoints = [
                { cLow: 0, cHigh: 54, iLow: 0, iHigh: 50 },
                { cLow: 55, cHigh: 154, iLow: 51, iHigh: 100 },
                { cLow: 155, cHigh: 254, iLow: 101, iHigh: 150 },
                { cLow: 255, cHigh: 354, iLow: 151, iHigh: 200 },
                { cLow: 355, cHigh: 424, iLow: 201, iHigh: 300 },
                // One Hazardous segment since the 2024 AQI revision: 425+ is AQI 301+,
                // and AQI 500 is 604 ug/m3 (EPA-403/B-26-003, Table 6 and footnote 4).
                { cLow: 425, cHigh: 604, iLow: 301, iHigh: 500 }
            ];
        } else {
            return -1;
        }
        
        // EPA AQI Technical Assistance Document (EPA-403/B-26-003), step 1: truncate first
        // (O3 ppm to 3 decimals = whole ppb, PM2.5 to 0.1 ug/m3, PM10 to a whole ug/m3),
        // so a value such as 35.45 can't fall in the gap between two breakpoints.
        const scale = (cleanParam === 'PM2.5' || cleanParam === 'PM25') ? 10 : 1;
        const conc = Math.floor(value * scale + 1e-6) / scale;

        const range = breakpoints.find(b => conc >= b.cLow && conc <= b.cHigh);
        if (!range) {
            if (conc < 0) return 0;
            const maxRange = breakpoints[breakpoints.length - 1];
            if (conc > maxRange.cHigh) {
                return maxRange.iHigh;
            }
            return -1; // not a number we can score; never return the concentration as an AQI
        }

        const aqi = ((range.iHigh - range.iLow) / (range.cHigh - range.cLow)) * (conc - range.cLow) + range.iLow;
        return Math.round(aqi);
    }

    static getAQIInfoForIndex(aqi: number) {
        return Number.isFinite(aqi) && aqi >= 0 ? CONFIG.aqiCategories.find(t => aqi <= t.max) : undefined;
    }

    static getAQIInfoByName(name: string) {
        return CONFIG.aqiCategories.find(t => t.category.toLowerCase() === name.toLowerCase());
    }

    static displaySiteName(name: string) {
        return Object.keys(CONFIG.sites).find(k => k.toLowerCase() === name.toLowerCase()) || name;
    }

    // Mississippi's calendar date, daysAgo days back, as YYYY-MM-DD
    static mississippiDate(daysAgo = 0, now = new Date()) {
        const d = new Date(`${now.toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })}T12:00:00Z`);
        d.setUTCDate(d.getUTCDate() - daysAgo);
        return d.toISOString().slice(0, 10);
    }

    // Category and color of a table/map row, from its AQI number (undefined when it has none)
    static rowInfo(row: AQIDataPoint) {
        return DataService.getAQIInfoForIndex(parseInt(row.aqi));
    }

    static normalizeAqsId(id: string) {
        const t = id.trim();
        return t.length === 12 && t.startsWith('840') ? t.slice(3) : t;
    }

    // Split one line of a quoted, comma-delimited file (HourlyAQObs)
    static splitCsvLine(line: string): string[] {
        const out: string[] = [];
        let cur = '';
        let quoted = false;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (quoted) {
                if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
                else if (ch === '"') quoted = false;
                else cur += ch;
            } else if (ch === '"') quoted = true;
            else if (ch === ',') { out.push(cur); cur = ''; }
            else cur += ch;
        }
        out.push(cur);
        return out;
    }

    // AirNow's HourlyAQObs_YYYYMMDDHH.dat carries, per site, the NowCast AQI for ozone, PM2.5
    // and PM10 and the 1-hour AQI for NO2 (AirNow "Hourly AQ Obs File" fact sheet), plus flags
    // for what the site measures. Returns AQS ID -> site for Mississippi sites.
    static parseNowCastFile(content: string): Map<string, NowCastSite> {
        const byId = new Map<string, NowCastSite>();
        const lines = content.split('\n');
        const header = DataService.splitCsvLine((lines[0] || '').trim());
        const col = (name: string) => header.indexOf(name);
        const idCol = col('AQSID');
        const prefixes: Record<string, string> = { 'OZONE': 'OZONE', 'PM2.5': 'PM25', 'PM10': 'PM10', 'NO2': 'NO2' };
        if (idCol < 0) return byId;
        for (const line of lines.slice(1)) {
            if (!/^"?(840)?28/.test(line)) continue; // cheap first pass over the national file
            const fields = DataService.splitCsvLine(line.trim());
            const field = (name: string) => (fields[col(name)] || '').trim();
            if (!AQS_MISSISSIPPI.test(field('AQSID'))) continue;
            const isActiveMdeq = field('Status') === 'Active' && field('DataSource').includes('Mississippi');
            const site: NowCastSite = { siteName: DataService.displaySiteName(field('SiteName')), aqis: {}, measures: [] };
            for (const [param, prefix] of Object.entries(prefixes)) {
                const v = field(`${prefix}_AQI`);
                if (v !== '' && Number.isFinite(Number(v))) site.aqis[param] = Math.round(Number(v));
                if (isActiveMdeq && field(`${prefix}_Measured`) === '1') site.measures.push(param);
            }
            byId.set(DataService.normalizeAqsId(field('AQSID')), site);
        }
        return byId;
    }

    static async fetchNowCast(hourlyProxyUrl: string): Promise<Map<string, NowCastSite> | null> {
        // Same hour as the hourly file, but it is only published in the dated folder
        const m = decodeURIComponent(hourlyProxyUrl).match(/HourlyData_((\d{4})(\d{4})\d{2})\.dat$/);
        if (!m) return null;
        const [, stamp, y, md] = m;
        const s3Url = `https://s3-us-west-1.amazonaws.com/files.airnowtech.org/airnow/${y}/${y}${md}/HourlyAQObs_${stamp}.dat`;
        try {
            const response = await fetch(`/api/proxy?url=${encodeURIComponent(s3Url)}`);
            return response.ok ? DataService.parseNowCastFile(await response.text()) : null;
        } catch {
            return null;
        }
    }

    // The "current" AQI must be AirNow's: for ozone and PM that is the NowCast, not one hour's
    // concentration scored against 8-hour/24-hour breakpoints (TAD EPA-403/B-26-003, "Real-time
    // AQI reporting: the NowCast"). Rows keep the one-hour estimate, flagged, until AirNow
    // publishes that hour's AQI file.
    static applyNowCast(data: ParsedAirQualityData, nowcast: Map<string, NowCastSite> | null) {
        data.allData.forEach(row => {
            const official = nowcast?.get(row.aqsId || '')?.aqis[row.parameter];
            if (official !== undefined && official >= 0) {
                row.aqi = String(official);
                row.aqiEstimated = false;
            } else {
                row.aqiEstimated = row.aqi !== '--';
            }
            row.aqiCategory = DataService.rowInfo(row)?.category || '';
        });
        if (nowcast && nowcast.size > 0) {
            DataService.addSitesWithoutReading(data, nowcast);
            data.monitors = DataService.monitorStatus(data, nowcast);
        }
    }

    // A monitor can miss an hour and still have an AQI, because the NowCast uses recent hours.
    // Keep it on the page: it may well be the site with the highest AQI in the state.
    static addSitesWithoutReading(data: ParsedAirQualityData, nowcast: Map<string, NowCastSite>) {
        const hour = data.allData[0];
        if (!hour) return;
        nowcast.forEach((site, aqsId) => site.measures.forEach(parameter => {
            const aqi = site.aqis[parameter];
            if (aqi === undefined || aqi < 0 || data.allData.some(r => r.aqsId === aqsId && r.parameter === parameter)) return;
            const row: AQIDataPoint = {
                siteName: site.siteName, parameter, units: NOWCAST_UNITS[parameter], value: null,
                aqi: String(aqi), aqiCategory: DataService.getAQIInfoForIndex(aqi)?.category || '', aqiEstimated: false,
                location: CONFIG.sites[site.siteName as keyof typeof CONFIG.sites] || null,
                date: hour.date, time: hour.time, observedAt: hour.observedAt, aqsId,
            };
            data.allData.push(row);
            (data.parameterData[parameter] ??= []).push(row);
            if (!data.parameters.includes(parameter)) data.parameters = [...data.parameters, parameter].sort();
        }));
    }

    // Whether the hour shown falls in Mississippi's ozone season
    static isOzoneSeason(data: ParsedAirQualityData): boolean {
        const observedAt = data.allData[0]?.observedAt;
        const month = Number(DataService.mississippiDate(0, observedAt ? new Date(observedAt) : new Date()).slice(5, 7));
        return CONFIG.ozoneSeasonMonths.includes(month);
    }

    // NO2 is left out: one site measures it, and its newest hour can arrive after the others
    static monitorStatus(data: ParsedAirQualityData, nowcast: Map<string, NowCastSite>): MonitorStatus[] {
        const inSeason = DataService.isOzoneSeason(data);
        const out: MonitorStatus[] = [];
        nowcast.forEach((site, aqsId) => site.measures.forEach(parameter => {
            if (parameter === 'NO2') return;
            const reporting = data.allData.some(r => r.aqsId === aqsId && r.parameter === parameter && r.aqi !== '--');
            const outOfSeason = parameter === 'OZONE' && !inSeason && !CONFIG.yearRoundOzoneSites.includes(site.siteName);
            if (reporting || !outOfSeason) out.push({ siteName: site.siteName, parameter, reporting });
        }));
        return out;
    }

    // The pollutant with the highest AQI, to open the page on
    static topParameter(data: ParsedAirQualityData): string {
        let top: AQIDataPoint | undefined;
        for (const row of data.allData) {
            const aqi = parseInt(row.aqi);
            if (aqi >= 0 && (!top || aqi > parseInt(top.aqi))) top = row;
        }
        return top?.parameter ?? data.parameters[0] ?? '';
    }

    static getHourlyDataUrl(dateStr?: string, absoluteOffset = 0) {
        let s3Url = '';
        const now = new Date();
        const localTodayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        const utcTodayStr = now.toISOString().split('T')[0];

        // If no date provided, or it matches local today OR UTC today, treat as current fetching logic
        if (!dateStr || dateStr === localTodayStr || dateStr === utcTodayStr) {
            const targetDate = new Date();
            // absoluteOffset is the number of hours to go back from NOW
            targetDate.setUTCHours(targetDate.getUTCHours() - absoluteOffset);

            const year = targetDate.getUTCFullYear();
            const month = String(targetDate.getUTCMonth() + 1).padStart(2, '0');
            const day = String(targetDate.getUTCDate()).padStart(2, '0');
            const hour = String(targetDate.getUTCHours()).padStart(2, '0');

            s3Url = `https://s3-us-west-1.amazonaws.com/files.airnowtech.org/airnow/today/HourlyData_${year}${month}${day}${hour}.dat`;
            // Remove cache buster to enable 5-minute CDN proxy caching
            return `/api/proxy?url=${encodeURIComponent(s3Url)}`;
        } else {
            const [y, m, d] = dateStr.split('-');
            const hour = String(23 - absoluteOffset).padStart(2, '0'); 
            s3Url = `https://s3-us-west-1.amazonaws.com/files.airnowtech.org/airnow/${y}/${y}${m}${d}/HourlyData_${y}${m}${d}${hour}.dat`;
            return `/api/proxy?url=${encodeURIComponent(s3Url)}`;
        }
    }

    static parseDatFile(content: string) {
        const lines = content.split('\n');
        const mssites: AQIDataPoint[] = [];
        const parameters = new Set<string>();
        const parameterData: Record<string, AQIDataPoint[]> = {};

        lines.forEach(line => {
            if (!line.trim()) return;
            const parts = line.split('|');

            // Site names aren't unique nationwide (Idaho DEQ also has a "Meridian"), so the AQS ID must
            // be in Mississippi. Checked first: formatting times for the whole national file is slow.
            if (parts.length >= 8 && AQS_MISSISSIPPI.test(parts[2].trim())) {
                let obsDate = parts[0]; // e.g., 03/04/26
                let obsTime = parts[1]; // e.g., 15:00
                let observedAt: string | undefined;

                // Calculate UTC to LST (America/Chicago)
                try {
                    // Assuming format MM/DD/YY and HH:MM
                    const [m, d, yStr] = obsDate.split('/');
                    const year = yStr.length === 2 ? `20${yStr}` : yStr;
                    const cleanTime = obsTime.includes(':') ? obsTime : `${obsTime}:00`;
 
                    // Create UTC Date ISO string
                    const utcDateString = `${year}-${m.padStart(2, '0')}-${d.padStart(2, '0')}T${cleanTime.padStart(5, '0')}:00Z`;
                    const dateObj = new Date(utcDateString);
 
                    if (!isNaN(dateObj.getTime())) {
                        observedAt = dateObj.toISOString();
                        obsDate = dateObj.toLocaleDateString('en-US', { timeZone: 'America/Chicago', month: '2-digit', day: '2-digit', year: '2-digit' });
                        obsTime = dateObj.toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: '2-digit', minute: '2-digit', hour12: true, timeZoneName: 'short' });
                    }
                } catch {
                    // Fallback to raw if parsing fails
                }
 
                const siteName = parts[3];
                const parameter = parts[5];
                const units = parts[6];
                const value = parseFloat(parts[7]);
 
                // One-hour estimate; fetchAirQualityData replaces it with AirNow's NowCast AQI
                const aqiVal = DataService.calculateAQI(parameter, value);
                const aqiValue = aqiVal >= 0 ? String(aqiVal) : '--';
                const category = DataService.getAQIInfoForIndex(aqiVal)?.category || '';

                const mappedSiteName = DataService.displaySiteName(siteName);

                const location = CONFIG.sites[mappedSiteName as keyof typeof CONFIG.sites];
                const isMdeqSite = location || (parts.length > 8 && parts[8].includes('Mississippi'));

                if (isMdeqSite && siteName && parameter && !isNaN(value)) {
                    if (mappedSiteName === 'Jackson NCORE' && parameter === 'RWD') return;

                    const dataPoint: AQIDataPoint = { siteName: mappedSiteName, parameter, units, value, aqi: aqiValue, aqiCategory: category, location: location || null, date: obsDate, time: obsTime, aqsId: DataService.normalizeAqsId(parts[2] || ''), observedAt };

                    mssites.push(dataPoint);
                    parameters.add(parameter);
                    if (!parameterData[parameter]) parameterData[parameter] = [];
                    parameterData[parameter].push(dataPoint);
                }
            }
        });

        // Ensure results are sorted by time descending (freshest at index 0)
        mssites.sort((a, b) => {
          try {
            const da = new Date(`${a.date} ${a.time}`).getTime();
            const db = new Date(`${b.date} ${b.time}`).getTime();
            return db - da;
          } catch { return 0; }
        });

        return { allData: mssites, parameters: Array.from(parameters).sort(), parameterData };
    }

    static getStatewideSummary(data: ParsedAirQualityData): StatewideSummary {
        const { allData, monitors } = data;
        const scored = allData.filter(p => parseInt(p.aqi) >= 0);
        // With no monitor list we can't tell who is missing, so don't give the all-clear either
        const coverage = monitors && monitors.length > 0 ? monitors.filter(m => m.reporting).length / monitors.length : 0;

        if (scored.length === 0) {
            return { maxAQI: null, hotspotSites: [], category: 'Unknown', color: NO_AQI_COLOR, textColor: '#000', parameter: '--', estimated: false, monitors, ozoneSeason: DataService.isOzoneSeason(data), limited: true };
        }

        const maxAQI = Math.max(...scored.map(p => parseInt(p.aqi)));
        const tied = scored.filter(p => parseInt(p.aqi) === maxAQI);
        const info = DataService.getAQIInfoForIndex(maxAQI)!;
        return {
            maxAQI,
            hotspotSites: Array.from(new Set(tied.map(p => p.siteName))),
            category: info.category,
            color: info.color,
            textColor: info.textColor,
            parameter: tied[0].parameter,
            estimated: !!tied[0].aqiEstimated,
            monitors,
            ozoneSeason: DataService.isOzoneSeason(data),
            limited: coverage < CONFIG.minCoverageForAllClear
        };
    }

    // estimateFallback: a newer hour whose official AQI wasn't published yet (see below)
    static async fetchAirQualityData(dateStr: string | null = null, absoluteOffset = 0, estimateFallback: ParsedAirQualityData | null = null): Promise<ParsedAirQualityData> {
        // Limit search to 6 hours to avoid infinite loops during outages
        if (absoluteOffset > 6) {
            if (estimateFallback) return estimateFallback;
            throw new Error(`AirNow search exhausted. No network data found for the last 6 hours.`);
        }

        const url = this.getHourlyDataUrl(dateStr || undefined, absoluteOffset);

        try {
            console.log(`SmartHour Fetch: ${url} (Offset: ${absoluteOffset})`);
            const response = await fetch(url);

            if (response.ok) {
                const text = await response.text();
                const parsed = this.parseDatFile(text);

                // Case: File exists but MDEQ data hasn't been appended yet (Top of Hour)
                if (parsed.allData.length === 0) {
                    console.log(`Hour ${absoluteOffset} file found but empty. Rolling back...`);
                    return this.fetchAirQualityData(dateStr, absoluteOffset + 1, estimateFallback);
                }

                const nowcast = await DataService.fetchNowCast(url);
                DataService.applyNowCast(parsed, nowcast);
                // AirNow posts an hour's official AQI file 30-40 minutes after that hour's data.
                // Until then, show the previous hour (official AQI, as AirNow.gov does) rather than
                // estimates; if that hour has no AQI file either, show this hour's estimates.
                if (!nowcast && !dateStr) {
                    return estimateFallback ?? this.fetchAirQualityData(dateStr, absoluteOffset + 1, parsed);
                }
                return parsed;
            }

            // Case: File doesn't exist yet (404)
            if (response.status === 404) {
                console.log(`Hour ${absoluteOffset} not published yet. Trying previous hour...`);
                return this.fetchAirQualityData(dateStr, absoluteOffset + 1, estimateFallback);
            }

            throw new Error(`Unexpected server response: ${response.status}`);
        } catch (err) {
            const error = err as Error;
            if (error.message.includes('exhausted')) throw error;
            console.warn(`Network error at offset ${absoluteOffset}, searching back...`, error);
            return this.fetchAirQualityData(dateStr, absoluteOffset + 1, estimateFallback);
        }
    }

    static async fetchHistoricalDailyNAAQS(dateStr: string): Promise<ParsedAirQualityData> {
        console.log(`Fetching AirNow daily summary (preliminary data) for: ${dateStr}`);
        const [y, m, d] = dateStr.split('-');

        const s3Url = `https://s3-us-west-1.amazonaws.com/files.airnowtech.org/airnow/${y}/${y}${m}${d}/daily_data.dat`;
        const proxyUrl = `/api/proxy?url=${encodeURIComponent(s3Url)}`;

        try {
            const response = await fetch(proxyUrl);
            if (!response.ok) {
                throw new Error(`Failed to fetch daily_data.dat: ${response.status}`);
            }

            const text = await response.text();
            const lines = text.split('\n');
            const mssites: AQIDataPoint[] = [];
            const parameters = new Set<string>();
            const parameterData: Record<string, AQIDataPoint[]> = {};

            lines.forEach(line => {
                if (!line.trim()) return;
                const parts = line.split('|');

                // Format: Date | AQSID | Site Name | Parameter | Units | Value | Averaging Period | Agency
                // Ex: 03/03/26|280110002|CLEVELAND|OZONE-8HR|PPB|39|8|Mississippi DEQ
                if (parts.length >= 8 && parts[7].includes('Mississippi')) {
                    const siteName = parts[2];
                    const parameter = parts[3];
                    const units = parts[4];
                    const value = parseFloat(parts[5]);

                    // Exclude OZONE-1HR: the daily ozone AQI is based on the daily max 8-hour average (OZONE-8HR)
                    if (parameter === 'OZONE-1HR') return;

                    const mappedSiteName = DataService.displaySiteName(siteName);

                    const location = CONFIG.sites[mappedSiteName as keyof typeof CONFIG.sites] || null;

                    // Specifically suppress windspeed readings if present
                    if (mappedSiteName === 'Jackson NCORE' && parameter === 'RWD') return;

                    const aqiVal = DataService.calculateAQI(parameter, value);

                    const dataPoint: AQIDataPoint = {
                        siteName: mappedSiteName,
                        parameter,
                        units,
                        value,
                        aqi: aqiVal >= 0 ? String(aqiVal) : '--',
                        aqiCategory: DataService.getAQIInfoForIndex(aqiVal)?.category || '',
                        location,
                        date: parts[0],
                        time: `Daily summary`
                    };

                    mssites.push(dataPoint);
                    parameters.add(parameter);
                    if (!parameterData[parameter]) {
                        parameterData[parameter] = [];
                    }
                    parameterData[parameter].push(dataPoint);
                }
            });

            return {
                allData: mssites,
                parameters: Array.from(parameters).sort(),
                parameterData
            };

        } catch (error) {
            console.error("Daily data fetch error:", error);
            throw error;
        }
    }

    // The last 10 complete days. Today is left out: its averages cover only part of the day.
    static async fetchTrendData(): Promise<{ points: TrendDataPoint[]; failedDates: string[] }> {
        const dates = Array.from({ length: 10 }, (_, i) => DataService.mississippiDate(i + 1));
        const failedDates: string[] = [];

        const results = await Promise.all(dates.map(async (dateStr) => {
            try {
                // Fetch AirNow's daily summaries for the day (preliminary data)
                const data = await this.fetchHistoricalDailyNAAQS(dateStr);

                // Map the parsed daily allData points to the format the TrendsChart expects
                return data.allData.flatMap((point) => point.value === null ? [] : [{
                    date: dateStr,
                    area: point.siteName,
                    parameter: point.parameter,
                    units: point.units,
                    value: point.value,
                    aqi: parseInt(point.aqi) // NaN when there is no AQI
                }]);
            } catch {
                console.warn(`Failed to fetch trend data for ${dateStr}`);
                failedDates.push(dateStr);
                return [];
            }
        }));

        if (failedDates.length === dates.length) throw new Error('No daily files could be loaded');
        return { points: results.flat(), failedDates: failedDates.sort() };
    }

    // AirNow's "Current Forecasts" service (/aq/forecast/current/) replaces the
    // "Forecasts By Zip Code" service that retires on 2026-09-30. It renames the
    // fields (DateForecast -> dateValid, Category{Number,Name} -> categoryNumber/
    // categoryName, AQI -> aqi, ...) and calls ozone "OZONE" instead of "O3".
    // Map either shape back to ForecastItem so ForecastView needs no changes.
    static normalizeForecast(raw: Record<string, unknown>): ForecastItem {
        const pick = (...keys: string[]) => {
            for (const k of keys) if (raw[k] !== undefined && raw[k] !== null && raw[k] !== '') return raw[k];
            return undefined;
        };
        const category = (raw.Category ?? {}) as { Number?: number; Name?: string };
        const parameter = String(pick('ParameterName', 'parameterName') ?? '').trim();
        const aqi = Number(pick('AQI', 'aqi'));
        const discussion = pick('Discussion', 'discussion');
        return {
            DateForecast: String(pick('DateForecast', 'dateValid') ?? '').trim().slice(0, 10),
            ParameterName: parameter.toUpperCase() === 'OZONE' ? 'O3' : parameter,
            AQI: Number.isFinite(aqi) ? aqi : -1,
            Category: {
                Number: Number(category.Number ?? pick('categoryNumber') ?? 0),
                Name: String(category.Name ?? pick('categoryName') ?? 'Unknown'),
            },
            Discussion: discussion === undefined ? undefined : String(discussion),
        };
    }

    // AirNow sends its errors as HTTP 200 with a WebServiceError body. "No current forecasts" is
    // normal outside forecast season; anything else (bad key, quota, outage) is a failure.
    static parseForecastReply(reply: unknown): ForecastItem[] {
        if (Array.isArray(reply)) return reply.map((r: Record<string, unknown>) => DataService.normalizeForecast(r));
        const message = (reply as { WebServiceError?: { Message?: string }[] } | null)?.WebServiceError?.[0]?.Message ?? '';
        if (/no current forecasts/i.test(message)) return [];
        throw new Error(`AirNow forecast error: ${message || 'unexpected reply'}`);
    }

    static async fetchForecastData(zipCode: string): Promise<ForecastItem[]> {
        // We proxy this through our Next.js API route to avoid CORS.
        // The API Key is injected server-side by the proxy, which only accepts this exact URL shape.
        // The current-forecast service returns today and the following days, so no &date= is needed.
        const apiUrl = `https://www.airnowapi.org/aq/forecast/current/?format=application/json&zipCode=${zipCode}&distance=25`;
        const proxyUrl = `/api/proxy?url=${encodeURIComponent(apiUrl)}`;

        try {
            console.log(`Fetching forecast proxy (Secure): ${proxyUrl}`);
            const response = await fetch(proxyUrl);

            if (response.ok) {
                return DataService.parseForecastReply(await response.json());
            }

            throw new Error(`Failed to fetch forecast: ${response.status}`);
        } catch (error) {
            console.error("Forecast Fetch Error:", error);
            throw error;
        }
    }
}
