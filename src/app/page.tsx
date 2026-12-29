"use client";

import { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';
import { CONFIG, DataService, NO_AQI_COLOR, OZONE_SEASON_NOTE, ParsedAirQualityData } from '@/lib/data';
import { Activity, Clock, TrendingUp, CloudRain, Flame, Filter } from 'lucide-react';
import ThemeToggle from '@/components/ThemeToggle';

// Dynamically import maps to avoid SSR issues with Leaflet
const AQIMap = dynamic(() => import('@/components/AQIMap'), { ssr: false, loading: () => <div className="h-[500px] w-full bg-slate-100 animate-pulse flex items-center justify-center rounded-xl border border-slate-200">Loading Interactive Map...</div> });
const BurnPermitsView = dynamic(() => import('@/components/BurnPermitsView'), { ssr: false, loading: () => <div className="h-[500px] w-full bg-slate-100 animate-pulse flex items-center justify-center rounded-xl border border-slate-200">Loading Burn Permits Dashboard...</div> });
// Import TrendsChart
import TrendsChart from '@/components/TrendsChart';
import ForecastView from '@/components/ForecastView';
import SummaryCards from '@/components/SummaryCards';

const ESTIMATE_NOTE = "Estimated from this hour's reading; AirNow hasn't published its official (NowCast) AQI for this hour yet.";
const NO_READING_NOTE = "No reading this hour; the AQI is AirNow's, from the monitor's recent hours.";

// What one request returned, tagged with the request it answers
interface LoadResult {
  key: string;
  data: ParsedAirQualityData | null;
  error: string;
  // How old the newest observation was when it loaded (the loader falls back up to 6 hours)
  ageHours: number | null;
}

async function loadData(historicalDate: string | null): Promise<Omit<LoadResult, 'key'>> {
  try {
    const data = historicalDate
      ? await DataService.fetchHistoricalDailyNAAQS(historicalDate)
      : await DataService.fetchAirQualityData();
    if (data.allData.length === 0) {
      return { data: null, error: 'No data points found for this selection. This may be due to a temporary AirNow service interruption.', ageHours: null };
    }
    const newest = data.allData[0].observedAt;
    return { data, error: '', ageHours: newest ? (Date.now() - Date.parse(newest)) / 3600e3 : null };
  } catch (err) {
    console.error('Frontend Fetch Error:', err);
    return { data: null, error: 'Unable to reach Air Quality servers. Please check your connection.', ageHours: null };
  }
}

function ExternalLinks() {
  return (
    <div className="flex flex-col gap-4 text-sm">
      <p className="text-white/40 font-bold tracking-widest text-[10px] uppercase mb-1">External Resources</p>
      <a href="https://www.airnow.gov/" target="_blank" className="flex items-center gap-2 text-white/70 hover:text-white transition-colors group">
        <span className="w-1.5 h-1.5 rounded-full bg-sky-400 group-hover:scale-125 transition-transform"></span>
        AirNow.gov
      </a>
      <a href="https://fire.airnow.gov/" target="_blank" className="flex items-center gap-2 text-white/70 hover:text-white transition-colors group">
        <span className="w-1.5 h-1.5 rounded-full bg-orange-400 group-hover:scale-125 transition-transform"></span>
        Fire & Smoke Map
      </a>
    </div>
  );
}

function ContactCard() {
  return (
    <div className="text-xs">
      <p className="text-white/40 font-bold tracking-widest text-[10px] uppercase mb-3">Questions & Feedback</p>
      <div className="bg-white/5 rounded-xl p-4 border border-white/5 hover:bg-white/10 transition-colors">
        <p className="font-bold text-white mb-1">Rodney Cuevas</p>
        <a href="mailto:RCuevas@mdeq.ms.gov" className="text-sky-300/80 hover:text-sky-300 font-medium break-all">
          RCuevas@mdeq.ms.gov
        </a>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const [activeTab, setActiveTab] = useState('current');
  const [historicalDate, setHistoricalDate] = useState(() => DataService.mississippiDate(1));
  const [refreshCount, setRefreshCount] = useState(0);
  const [result, setResult] = useState<LoadResult | null>(null);
  const [chosenParam, setChosenParam] = useState('');
  const [legendFilter, setLegendFilter] = useState<string[]>([]);

  const refresh = () => setRefreshCount(n => n + 1);
  const selectTab = (id: string) => {
    setActiveTab(id);
    setChosenParam('');
    refresh();
  };

  // The request the page is showing now. A result only counts when it answers this request, so a
  // slow reply for another tab or date can never land on the wrong page.
  const isDataTab = activeTab === 'current' || activeTab === 'historical';
  const requestDate = activeTab === 'historical' ? historicalDate : null;
  const requestKey = `${activeTab}|${requestDate}|${refreshCount}`;
  const settled = result?.key === requestKey ? result : null;
  const loading = isDataTab && !settled;
  const data = settled?.data ?? null;
  const error = settled?.error ?? '';

  useEffect(() => {
    if (!isDataTab) return;
    let superseded = false;
    loadData(requestDate).then(loaded => {
      if (!superseded) setResult({ key: requestKey, ...loaded });
    });
    return () => { superseded = true; };
  }, [isDataTab, requestDate, requestKey]);

  useEffect(() => {
    // Only auto-refresh current tab
    if (activeTab !== 'current') return;
    const interval = setInterval(() => setRefreshCount(n => n + 1), 10 * 60 * 1000); // 10 min refresh to match new cache
    return () => clearInterval(interval);
  }, [activeTab]);

  // Open on the pollutant behind the highest AQI, until the visitor picks one
  const param = !data ? '' : data.parameters.includes(chosenParam) ? chosenParam : DataService.topParameter(data);
  const rows = (data?.parameterData[param] || []).filter(row => !legendFilter.includes(DataService.rowInfo(row)?.category || ''));
  const paramMonitors = (data?.monitors || []).filter(m => m.parameter === param);
  const silentMonitors = paramMonitors.filter(m => !m.reporting);
  const statewideSummary = activeTab === 'current' && data ? DataService.getStatewideSummary(data) : null;

  // Header shows the hour the data is for, not the browser's clock
  const newestObservation = activeTab === 'current' ? data?.allData[0]?.observedAt : undefined;
  const observedLabel = newestObservation
    ? new Date(newestObservation).toLocaleString('en-US', { timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
    : null;
  // AirNow publishes hour H at about H+35 min, so a normal load is 1-2 hours old
  const isDelayed = (settled?.ageHours ?? 0) > 3;

  const navItems = [
    { id: 'current', label: 'Current Air Quality', short: 'Current', icon: Activity },
    { id: 'historical', label: 'Historical Data', short: 'Historical', icon: Clock },
    { id: 'trends', label: 'Historical Trends', short: 'Trends', icon: TrendingUp },
    { id: 'forecast', label: 'Air Quality Forecast', short: 'Forecast', icon: CloudRain },
    { id: 'burn', label: 'MFC Burn Permits', short: 'Permits', icon: Flame },
  ];

  return (
    <div className="flex flex-col md:flex-row min-h-screen bg-slate-50 dark:bg-slate-950 font-sans text-slate-800 dark:text-slate-100 transition-colors duration-300">

      {/* Sidebar; on phones, a compact bar so the readings start on the first screen */}
      <aside className="w-full md:w-64 premium-sidebar text-white p-3 md:p-6 shadow-xl z-20 flex flex-col">
        <div className="flex items-center gap-3 mb-3 md:block md:text-center md:mb-10">
          <a href="https://www.mdeq.ms.gov/" target="_blank" rel="noreferrer" className="block transform hover:scale-105 transition-transform duration-300">
            <img src="/msdeq_logo.jpeg" alt="MDEQ Logo" className="w-10 rounded-lg md:w-20 md:rounded-2xl md:mx-auto md:mb-4 shadow-2xl bg-white p-0.5 md:p-1.5" />
          </a>
          <div>
            <h1 className="font-bold text-base md:text-xl tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-white to-sky-200">MS Air Quality</h1>
            <p className="text-[10px] uppercase tracking-widest text-sky-300/60 font-bold md:mt-1">Real-time Dashboard</p>
          </div>
        </div>

        <nav className="grid grid-cols-5 gap-1 md:flex md:flex-col md:gap-2">
          {navItems.map(item => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => selectTab(item.id)}
                aria-label={item.label}
                aria-current={isActive ? 'page' : undefined}
                className={`flex flex-col md:flex-row items-center gap-1 md:gap-3 px-1 py-2 md:px-4 md:py-3 rounded-xl transition-all font-medium text-[11px] md:text-sm whitespace-nowrap
                  ${isActive ? 'bg-white/20 text-white shadow-sm' : 'text-white/70 hover:bg-white/10 hover:text-white'}`}
              >
                <Icon size={18} className={isActive ? 'text-sky-300' : ''} suppressHydrationWarning />
                <span className="md:hidden">{item.short}</span>
                <span className="hidden md:inline">{item.label}</span>
              </button>
            )
          })}
        </nav>

        <div className="hidden md:block">
          <div className="mt-8 pt-6 border-t border-white/10"><ExternalLinks /></div>
          <div className="mt-6 pt-6 border-t border-white/10"><ContactCard /></div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 p-4 md:p-8 max-w-7xl mx-auto w-full">

        {/* Header */}
        <header className="flex flex-col lg:flex-row justify-between items-start lg:items-center mb-8 gap-6">
          <div>
            <h2 className="text-3xl md:text-4xl font-black tracking-tight text-slate-900 dark:text-white">
              Mississippi <span className="text-primary">Ambient Air</span> Quality
            </h2>
            <p className="text-slate-500 dark:text-slate-400 font-medium mt-1">Live environmental data from the MDEQ Monitoring Network.</p>
          </div>
          <div className="flex items-center gap-4 w-full lg:w-auto">
            <div className="glass px-6 py-3 rounded-2xl text-xs font-black text-slate-500 dark:text-slate-400 flex items-center gap-4 shadow-xl border-slate-200/50 dark:border-slate-800/50 grow lg:grow-0 justify-center group divide-x divide-slate-200 dark:divide-slate-800">
              {observedLabel && (
                <div className="flex items-center gap-3 pr-4">
                  {isDelayed
                    ? <div className="w-2 h-2 rounded-full bg-amber-500"></div>
                    : <div className="w-2 h-2 rounded-full bg-primary animate-pulse shadow-[0_0_8px_oklch(var(--primary)/0.5)]"></div>}
                  <span className={`uppercase tracking-[0.2em] ${isDelayed ? 'text-amber-600 dark:text-amber-400' : 'text-primary'}`}>{isDelayed ? 'Delayed' : 'Live'}</span>
                </div>
              )}
              <div className={`flex items-center gap-3 ${observedLabel ? 'pl-4' : ''}`}>
                <Clock size={16} className="text-slate-400 group-hover:text-primary transition-colors" suppressHydrationWarning />
                <span className="uppercase tracking-widest tabular-nums" suppressHydrationWarning>
                  {activeTab === 'current'
                    ? (observedLabel ? `Data for ${observedLabel}` : 'Loading latest hour...')
                    : new Date().toLocaleDateString('en-US', { timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric' })}
                </span>
              </div>
            </div>
            <ThemeToggle />
          </div>
        </header>

        {/* Tab Content */}
        {isDataTab && (
          <div className="flex flex-col gap-6 md:gap-8 animate-in fade-in slide-in-from-bottom-6 duration-700 ease-out">

            {/* Legend */}
            <div className="glass p-4 md:p-5 rounded-2xl flex flex-wrap gap-2 md:gap-3 items-center justify-between text-[11px] font-bold tracking-wide uppercase">
              <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 mr-2">
                 <Filter size={14} className="text-primary" />
                 <span>Show or Hide by Status:</span>
              </div>
              {CONFIG.aqiCategories.map(level => {
                const isExcluded = legendFilter.includes(level.category);
                return (
                  <button
                    key={level.category}
                    onClick={() => setLegendFilter(prev => prev.includes(level.category) ? prev.filter(c => c !== level.category) : [...prev, level.category])}
                    className={`flex items-center gap-2 transition-all duration-300 py-1.5 px-3 rounded-full border ${isExcluded ? 'opacity-30 grayscale' : 'opacity-100 shadow-sm'}`}
                    style={{ borderColor: level.color + '40', backgroundColor: !isExcluded ? level.color + '10' : 'transparent' }}
                  >
                    <div className="w-3 h-3 rounded-full shadow-inner" style={{ backgroundColor: level.color }}></div>
                    <span className={isExcluded ? 'text-slate-400' : 'text-slate-700 dark:text-slate-200'}>{level.category === 'Unhealthy for Sensitive Groups' ? 'USG' : level.category}</span>
                  </button>
                )
              })}
              <button 
                onClick={() => setLegendFilter([])}
                className={`text-[10px] text-primary hover:underline ml-auto ${legendFilter.length === 0 ? 'invisible' : 'visible'}`}
              >
                Clear Filters
              </button>
            </div>

            <div className="glass p-4 md:p-6 rounded-3xl shadow-lg flex flex-wrap items-center justify-between gap-4 md:gap-6 border-slate-200/50 dark:border-slate-800/50">
              <div className="flex flex-wrap items-center gap-4 md:gap-6">
                <div className="flex flex-wrap items-center gap-2 md:gap-4">
                  <label className="font-black text-[10px] uppercase tracking-[0.2em] text-slate-400 dark:text-slate-500 whitespace-nowrap">Pollutant:</label>
                  <select
                    value={param}
                    onChange={(e) => setChosenParam(e.target.value)}
                    className="bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-xl px-4 py-2.5 outline-none focus:ring-4 focus:ring-primary/20 focus:border-primary font-bold text-sm min-w-[140px] transition-all cursor-pointer"
                    disabled={!data || data.parameters.length === 0}
                  >
                    {data?.parameters.map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>

                {activeTab === 'historical' && (
                  <div className="flex flex-wrap items-center gap-2 md:gap-4 md:border-l border-slate-200 dark:border-slate-800 md:pl-6">
                    <label className="font-black text-[10px] uppercase tracking-[0.2em] text-slate-400 dark:text-slate-500 whitespace-nowrap">Reference Date:</label>
                    <input
                      type="date"
                      value={historicalDate}
                      max={DataService.mississippiDate(1) /* today's averages cover only part of the day */}
                      onChange={(e) => { if (e.target.value) setHistoricalDate(e.target.value); }}
                      className="bg-slate-50/50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-xl px-4 py-2.5 outline-none focus:ring-4 focus:ring-primary/20 focus:border-primary font-bold text-sm transition-all"
                    />
                  </div>
                )}
              </div>

              <button
                onClick={refresh}
                className="bg-[#0b3d91] hover:bg-[#1e3a8a] text-white px-5 py-2.5 rounded-lg font-medium transition-colors flex items-center gap-2 shadow-sm"
              >
                Refresh Data
              </button>
            </div>

            {loading && <div className="text-center p-12 bg-white dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800/80 rounded-2xl shadow-sm"><div className="animate-spin w-10 h-10 border-4 border-sky-500 border-t-transparent rounded-full mx-auto mb-4"></div><p className="text-slate-500 dark:text-slate-400 font-medium tracking-wide">Fetching Air Quality Data...</p></div>}

            {error && <div className="bg-red-50 dark:bg-red-950/20 border-l-4 border-red-500 text-red-700 dark:text-red-300 p-6 rounded-r-lg font-medium shadow-sm flex items-center gap-4 border border-red-200/50 dark:border-red-900/50">
              <div className="w-8 h-8 rounded-full bg-red-100 dark:bg-red-900/20 flex items-center justify-center flex-shrink-0 text-red-500 dark:text-red-400 font-bold">!</div>
              {error}
            </div>}

            {!loading && !error && (!data || !param) && (
              <div className="text-center p-16 glass rounded-3xl border-slate-200 dark:border-slate-800">
                <p className="text-slate-500 dark:text-slate-400 font-bold text-lg">No data available for this selection.</p>
              </div>
            )}

            {!loading && !error && data && param && (
              <>
                {/* On phones the statewide status comes before the controls */}
                {statewideSummary && <div className="order-first md:order-none"><SummaryCards summary={statewideSummary} /></div>}

                <AQIMap data={rows} />

                <div className="glass rounded-3xl shadow-xl overflow-hidden border-slate-200 dark:border-slate-800">
                  <div className="px-8 py-5 border-b border-slate-200/50 dark:border-slate-800/50 flex flex-wrap gap-2 justify-between items-center">
                    <h3 className="font-extrabold text-xl text-slate-800 dark:text-white">
                      {activeTab === 'current' ? 'Live Network Readings' : 'Daily AQI Summary'} ({param})
                    </h3>
                    {activeTab === 'current' && paramMonitors.length > 0 && (
                      <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">{paramMonitors.length - silentMonitors.length} of {paramMonitors.length} monitors reporting</span>
                    )}
                    {activeTab === 'historical' && (
                      <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500">Preliminary AirNow data, not for NAAQS compliance</span>
                    )}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm border-collapse">
                      <thead className="bg-slate-50/50 dark:bg-slate-900/50 text-slate-400 dark:text-slate-500 font-bold uppercase text-[10px] tracking-[0.2em] border-b border-slate-200/50 dark:border-slate-800/50">
                        <tr>
                          <th className="px-8 py-5">Monitoring Site</th>
                          <th className="px-8 py-5">Observation</th>
                          <th className="px-8 py-5 text-right">AQI</th>
                          <th className="px-8 py-5 text-right">Concentration</th>
                          <th className="px-3 py-5">Units</th>
                          <th className="px-8 py-5">AQI Descriptor</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                        {rows.map((row, i) => {
                            const aqiInfo = DataService.rowInfo(row);
                            const color = aqiInfo?.color ?? NO_AQI_COLOR;
                            return (
                              <tr key={i} className="group hover:bg-primary/5 transition-colors duration-200">
                                <td className="px-8 py-5 font-bold text-slate-700 dark:text-slate-200 group-hover:text-primary transition-colors">{row.siteName}</td>
                                <td className="px-8 py-5 text-slate-500 dark:text-slate-400 font-medium">{row.time || '--'}</td>
                                <td className="px-8 py-5 text-xl font-black text-slate-900 dark:text-white text-right tabular-nums">
                                  {row.aqi}
                                  {row.aqiEstimated && <span title={ESTIMATE_NOTE} className="text-slate-400 cursor-help">*</span>}
                                </td>
                                <td className="px-8 py-5 text-base font-bold text-slate-500 dark:text-slate-400 text-right tabular-nums">{row.value ?? <span title={NO_READING_NOTE} className="cursor-help">--</span>}</td>
                                <td className="px-3 py-5 text-[10px] font-black text-slate-400 dark:text-slate-600 uppercase tracking-widest">{row.units}</td>
                                <td className="px-8 py-5">
                                  <span
                                    className="inline-flex items-center px-4 py-2 rounded-xl text-[10px] font-black tracking-widest uppercase border shadow-sm transition-transform group-hover:scale-105"
                                    style={{
                                      backgroundColor: `${color}15`,
                                      color: !aqiInfo ? '#64748b' : color === '#ffff00' ? '#9a4700' : color,
                                      borderColor: `${color}30`
                                    }}
                                  >
                                    <span className="w-2.5 h-2.5 rounded-full mr-2.5 shadow-lg border border-white/20" style={{ backgroundColor: color }}></span>
                                    {aqiInfo?.category ?? 'No AQI'}
                                  </span>
                                </td>
                              </tr>
                            )
                        })}
                      </tbody>
                    </table>
                  </div>
                  {activeTab === 'current' && silentMonitors.length > 0 && (
                    <p className="px-8 py-4 text-xs font-medium text-amber-700 dark:text-amber-400 border-t border-slate-200/50 dark:border-slate-800/50">Not reporting this hour: {silentMonitors.map(m => m.siteName).join(', ')}</p>
                  )}
                  {activeTab === 'current' && param === 'OZONE' && !DataService.isOzoneSeason(data) && (
                    <p className="px-8 py-4 text-xs font-medium text-slate-500 dark:text-slate-400 border-t border-slate-200/50 dark:border-slate-800/50">{OZONE_SEASON_NOTE}</p>
                  )}
                  {rows.some(row => row.value === null) && (
                    <p className="px-8 py-4 text-xs font-medium text-slate-500 dark:text-slate-400 border-t border-slate-200/50 dark:border-slate-800/50">-- {NO_READING_NOTE}</p>
                  )}
                  {rows.some(row => row.aqiEstimated) && (
                    <p className="px-8 py-4 text-xs font-medium text-slate-500 dark:text-slate-400 border-t border-slate-200/50 dark:border-slate-800/50">* {ESTIMATE_NOTE}</p>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* Other Tabs */}
        {activeTab === 'burn' && (
          <BurnPermitsView />
        )}

        {/* Trends Tab */}
        {activeTab === 'trends' && (
          <div className="glass p-4 md:p-8 rounded-3xl animate-in fade-in slide-in-from-bottom-4 md:mt-8">
            <div className="flex items-center gap-4 mb-8 pb-6 border-b border-slate-100 dark:border-slate-800/60">
              <div className="w-16 h-16 bg-sky-50 dark:bg-sky-950/30 text-sky-500 rounded-full flex items-center justify-center shadow-inner">
                <TrendingUp size={28} />
              </div>
              <div>
                <h3 className="text-2xl font-extrabold text-slate-800 dark:text-white">Historical Trends</h3>
                <p className="text-slate-500 dark:text-slate-400 font-medium">The last 10 complete days, using preliminary (unvalidated) AirNow daily data.</p>
              </div>
            </div>
            <TrendsChart />
          </div>
        )}

        {/* Forecast Tab */}
        {activeTab === 'forecast' && (
          <div className="glass p-4 md:p-8 rounded-3xl animate-in fade-in slide-in-from-bottom-4 md:mt-8">
            <div className="flex items-center gap-4 mb-8 pb-6 border-b border-slate-100 dark:border-slate-800/60">
              <div className="w-16 h-16 bg-sky-50 dark:bg-sky-950/30 text-sky-500 rounded-full flex items-center justify-center shadow-inner">
                <CloudRain size={28} />
              </div>
              <div>
                <h3 className="text-2xl font-extrabold text-slate-800 dark:text-white">Air Quality Forecast</h3>
                <p className="text-slate-500 dark:text-slate-400 font-medium">Live 24-hour pollutant projections from AirNow.</p>
              </div>
            </div>
            <ForecastView />
          </div>
        )}

        <footer className="md:hidden mt-8 premium-sidebar text-white rounded-2xl p-6 space-y-6">
          <ExternalLinks />
          <ContactCard />
        </footer>
      </main>
    </div>
  );
}
