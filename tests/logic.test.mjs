// Run with `npm test` (Node 22.18 or later, which runs the .ts files directly).
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG, DataService as D } from '../src/lib/data.ts';
import { parseBurnPermits } from '../src/lib/burnPermits.ts';
import { mfcPermitsUrl, resolveProxyTarget } from '../src/lib/proxyTargets.ts';

console.log = console.warn = console.error = () => {};

// ---- small AirNow files
const HEADER = ['AQSID', 'SiteName', 'Status', 'DataSource', 'OZONE_AQI', 'PM10_AQI', 'PM25_AQI', 'NO2_AQI', 'OZONE_Measured', 'PM10_Measured', 'PM25_Measured', 'NO2_Measured'];
const csv = (rows) => [HEADER, ...rows].map((r) => r.map((v) => `"${v}"`).join(',')).join('\n');
const site = (id, name, { o3 = '', pm10 = '', pm25 = '', measures = '1010', status = 'Active', source = 'Mississippi DEQ' } = {}) =>
    [id, name, status, source, o3, pm10, pm25, '', ...measures];
const hourly = (date, time, rows) => rows.map(([id, name, param, value, source = 'Mississippi DEQ']) => `${date}|${time}|${id}|${name}|-6|${param}|UG/M3|${value}|${source}`).join('\n');
const load = (hourlyFile, aqiFile) => {
    const data = D.parseDatFile(hourlyFile);
    D.applyNowCast(data, aqiFile === null ? null : D.parseNowCastFile(aqiFile));
    return data;
};
const CLE = ['280110002', 'CLEVELAND'], HER = ['280330002', 'HERNANDO'], JAX = ['280490020', 'Jackson NCORE'], TUP = ['280810005', 'TUPELOAP'];
const stubFetch = (t, reply) => t.mock.method(globalThis, 'fetch', async (url) => reply(decodeURIComponent(String(url))));

test('AQI equals EPA Table 6 at every breakpoint edge', () => {
    const edges = {
        'PM2.5': [[0, 0], [9, 50], [9.1, 51], [35.4, 100], [35.5, 101], [55.4, 150], [55.5, 151], [125.4, 200], [125.5, 201], [225.4, 300], [225.5, 301], [325.4, 500]],
        'OZONE': [[0, 0], [54, 50], [55, 51], [70, 100], [71, 101], [85, 150], [86, 151], [105, 200], [106, 201], [200, 300]],
        'PM10': [[0, 0], [54, 50], [55, 51], [154, 100], [155, 101], [254, 150], [255, 151], [354, 200], [355, 201], [424, 300], [425, 301], [604, 500]],
    };
    for (const [param, pairs] of Object.entries(edges)) for (const [conc, aqi] of pairs) assert.equal(D.calculateAQI(param, conc), aqi, `${param} ${conc}`);
    assert.equal(D.calculateAQI('OZONE', 78.53), 126); // the EPA document's worked example
    assert.equal(D.calculateAQI('PM2.5', 35.45), 100); // truncated, not rounded
    assert.equal(D.calculateAQI('SO2', 40), -1);
});

test('category colors are the EPA standard ones', () => {
    assert.deepEqual(CONFIG.aqiCategories.map((c) => c.color), ['#00e400', '#ffff00', '#ff7e00', '#ff0000', '#8f3f97', '#7e0023']);
    assert.equal(D.getAQIInfoForIndex(60).textColor, '#000');
    assert.equal(D.getAQIInfoByName('very unhealthy').color, '#8f3f97');
});

test('only Mississippi monitors are kept', () => {
    const data = load(
        hourly('12/29/26', '15:00', [[...CLE, 'PM2.5', 7], ['840160011014', 'Meridian', 'PM2.5', 90, 'Idaho Department of Environmental Quality']]),
        csv([site(...CLE, { pm25: 38 }), site('288GH1010001', 'Accra', { pm25: 160, measures: '0010', source: 'U.S. Department of State Ghana - Accra' })]));
    assert.deepEqual(data.allData.map((r) => r.siteName), ['CLEVELAND']);
});

test('a monitor with an AirNow AQI but no reading this hour stays, and can be the hotspot', () => {
    const data = load(hourly('12/28/26', '16:00', [[...CLE, 'PM2.5', 9]]), csv([site(...CLE, { pm25: 52 }), site(...HER, { pm25: 60 })]));
    const row = data.parameterData['PM2.5'].find((r) => r.siteName === 'HERNANDO');
    assert.equal(row.value, null);
    assert.equal(row.aqi, '60');
    assert.equal(row.time, data.allData[0].time);
    const s = D.getStatewideSummary(data);
    assert.equal(s.maxAQI, 60);
    assert.deepEqual(s.hotspotSites, ['HERNANDO']);
});

test('missing monitors are listed, and too few of them withholds the all-clear', () => {
    const aqi = csv([site(...CLE, { pm25: 38 }), site(...HER), site(...JAX, { measures: '1110' })]);
    const data = load(hourly('12/29/26', '15:00', [[...CLE, 'PM2.5', 7]]), aqi);
    const s = D.getStatewideSummary(data);
    assert.equal(s.category, 'Good');
    assert.equal(s.limited, true);
    assert.deepEqual(data.monitors.filter((m) => !m.reporting).map((m) => `${m.siteName} ${m.parameter}`), ['HERNANDO PM2.5', 'Jackson NCORE OZONE', 'Jackson NCORE PM2.5', 'Jackson NCORE PM10']);
});

test('seasonal ozone monitors count as missing in summer, not in winter', () => {
    const aqi = csv([site(...CLE, { pm25: 38 }), site(...TUP, { measures: '1000' })]);
    const winter = load(hourly('12/29/26', '15:00', [[...CLE, 'PM2.5', 7]]), aqi);
    assert.deepEqual(winter.monitors, [{ siteName: 'CLEVELAND', parameter: 'PM2.5', reporting: true }]);
    assert.equal(D.getStatewideSummary(winter).limited, false);
    assert.equal(D.getStatewideSummary(winter).ozoneSeason, false);
    const summer = load(hourly('07/15/26', '15:00', [[...CLE, 'PM2.5', 7]]), aqi);
    assert.equal(D.getStatewideSummary(summer).ozoneSeason, true);
    assert.deepEqual(summer.monitors.filter((m) => !m.reporting).map((m) => m.siteName), ['CLEVELAND', 'TUPELOAP']);
});

test('ozone season is March 1 through October 31, Mississippi time', () => {
    const season = (date, time) => D.isOzoneSeason(D.parseDatFile(hourly(date, time, [[...CLE, 'PM2.5', 7]])));
    assert.equal(season('03/01/26', '05:00'), false); // still Feb 28, 11 PM CST
    assert.equal(season('03/01/26', '06:00'), true);
    assert.equal(season('11/01/26', '04:00'), true); // still Oct 31, 11 PM CDT
    assert.equal(season('11/01/26', '05:00'), false);
});

test('no AQI at all is Unknown, not Good or elevated', () => {
    const s = D.getStatewideSummary(load(hourly('12/29/26', '15:00', [[...JAX, 'TEMP', 7.6]]), csv([])));
    assert.equal(s.category, 'Unknown');
    assert.equal(s.maxAQI, null);
    assert.deepEqual(s.hotspotSites, []);
});

test('hotspot ties list every site, and the page opens on the top pollutant', () => {
    const data = load(hourly('12/29/26', '15:00', [[...CLE, 'PM2.5', 7], [...HER, 'PM2.5', 7], [...JAX, 'OZONE', 24]]),
        csv([site(...CLE, { pm25: 55 }), site(...HER, { pm25: 55 }), site(...JAX, { o3: 17 })]));
    assert.deepEqual(D.getStatewideSummary(data).hotspotSites, ['CLEVELAND', 'HERNANDO']);
    assert.equal(D.topParameter(data), 'PM2.5');
});

test('times show in Central, standard and daylight', () => {
    assert.match(D.parseDatFile(hourly('12/29/26', '15:00', [[...CLE, 'PM2.5', 7]])).allData[0].time, /09:00 AM CST/);
    assert.match(D.parseDatFile(hourly('07/15/26', '15:00', [[...CLE, 'PM2.5', 7]])).allData[0].time, /10:00 AM CDT/);
});

test('Mississippi dates step whole days, including across clock changes', () => {
    assert.equal(D.mississippiDate(0, new Date('2026-12-30T03:00:00Z')), '2026-12-29'); // 9 PM CST
    assert.equal(D.mississippiDate(1, new Date('2026-11-02T05:30:00Z')), '2026-10-31'); // 11:30 PM CST on the 25-hour day
    assert.equal(D.mississippiDate(1, new Date('2027-01-01T18:00:00Z')), '2026-12-31');
});

test('without an official AQI file, the previous hour is used, then flagged estimates', async (t) => {
    const good = hourly('12/29/26', '15:00', [[...CLE, 'PM2.5', 7]]);
    let aqiCalls = 0;
    stubFetch(t, (u) => u.includes('AQObs')
        ? (aqiCalls++ === 0 ? new Response('', { status: 404 }) : new Response(csv([site(...CLE, { pm25: 38 })])))
        : new Response(good));
    assert.equal((await D.fetchAirQualityData()).allData[0].aqiEstimated, false);
    t.mock.restoreAll();
    stubFetch(t, (u) => u.includes('AQObs') ? new Response('', { status: 404 }) : new Response(good));
    const data = await D.fetchAirQualityData();
    assert.equal(data.allData[0].aqiEstimated, true);
    assert.equal(D.getStatewideSummary(data).limited, true); // can't tell who is missing
});

test('an AirNow outage is an error, never data', async (t) => {
    stubFetch(t, () => new Response('', { status: 503 }));
    await assert.rejects(D.fetchAirQualityData());
    await assert.rejects(D.fetchTrendData());
});

test('trends cover 10 complete days, without today, and name the days that failed', async (t) => {
    const urls = [];
    const bad = D.mississippiDate(3);
    stubFetch(t, (u) => {
        urls.push(u);
        return u.includes(bad.replaceAll('-', '')) ? new Response('', { status: 503 }) : new Response('12/28/26|280110002|CLEVELAND|PM2.5-24hr|UG/M3|10|24|Mississippi DEQ');
    });
    const { points, failedDates } = await D.fetchTrendData();
    assert.equal(urls.length, 10);
    assert.ok(!urls.some((u) => u.includes(`/${D.mississippiDate().replaceAll('-', '')}/`)));
    assert.equal(points.length, 9);
    assert.deepEqual(failedDates, [bad]);
});

test('forecast: off-season is empty, any other AirNow error is a failure', () => {
    const err = (m) => ({ WebServiceError: [{ Message: m }] });
    assert.deepEqual(D.parseForecastReply(err('Error - There are no current forecasts available for the requested reporting area: Jackson, MS.')), []);
    assert.throws(() => D.parseForecastReply(err('Invalid API key')));
    assert.throws(() => D.parseForecastReply({}));
    const [f] = D.parseForecastReply([{ dateValid: '2026-08-20', parameterName: 'OZONE', aqi: 49, categoryNumber: 1, categoryName: 'Good' }]);
    assert.deepEqual([f.ParameterName, f.AQI, f.Category.Name, f.DateForecast], ['O3', 49, 'Good', '2026-08-20']);
});

test('burn permits: an error reply throws, an empty day does not', () => {
    assert.throws(() => parseBurnPermits({ error: { code: 400 } }));
    assert.throws(() => parseBurnPermits(null));
    assert.deepEqual(parseBurnPermits({ features: [] }), []);
});

test('the proxy accepts the permit request the page makes, and no wider one', () => {
    const url = mfcPermitsUrl('2026-12-29');
    assert.equal(resolveProxyTarget(url)?.addApiKey, false);
    const fields = new URL(url).searchParams.get('outFields').split(',');
    assert.deepEqual(fields, ['objectid', 'county', 'latitude_dd', 'longitude_dd', 'burn_acres_estimate', 'burn_type', 'burn_purpose', 'day_night', 'permit_date']);
    for (const wider of ['*', `${fields.join(',')},burn_permit_id`]) {
        const u = new URL(url);
        u.searchParams.set('outFields', wider);
        assert.equal(resolveProxyTarget(u.toString()), null);
    }
});
