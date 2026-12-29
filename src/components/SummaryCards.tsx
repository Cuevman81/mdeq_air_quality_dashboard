"use client";

import React from 'react';
import { ShieldCheck, Activity, Wind, Heart } from 'lucide-react';
import { DataService, OZONE_SEASON_NOTE, StatewideSummary } from '@/lib/data';

export default function SummaryCards({ summary }: { summary: StatewideSummary }) {
    const { hotspotSites, category, monitors } = summary;
    const hotspotLabel = hotspotSites.length > 1 ? 'Regional Hotspots' : 'Regional Hotspot';

    // Display logic: "SITE1 & SITE2" if 2, or "X LOCATIONS" if more.
    const hotspotDisplay = hotspotSites.length === 0 ? 'None'
        : hotspotSites.length <= 2 ? hotspotSites.join(' & ')
        : `${hotspotSites.length} Locations`;

    const missing = (monitors || []).filter(m => !m.reporting);
    // A Good reading from a few monitors isn't an all-clear for the state
    const unconfirmed = category === 'Good' && summary.limited;

    const status = category === 'Unknown' ? { emoji: '❔', message: 'No Current AQI', condition: 'Unknown', tip: "No Mississippi monitor has a current AQI. Check AirNow.gov for conditions in your area." }
        : unconfirmed ? { emoji: '❔', message: 'Limited Monitoring Data', condition: 'Good where reporting', tip: "Too few monitors are reporting to describe the whole state. Check AirNow.gov for conditions in your area." }
        : {
            emoji: category === 'Good' ? '😊' : category === 'Moderate' ? '👍' : '⚠️',
            message: category === 'Good' ? 'Mississippi is Breathing Easy' : category === 'Moderate' ? 'Air Quality is Acceptable' : 'Elevated Levels Detected',
            condition: category,
            tip: DataService.getAQIInfoByName(category)?.health
        };

    return (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-8 md:mb-2 animate-in fade-in slide-in-from-top-6 duration-1000 ease-out">
            {/* Statewide Status Card */}
            <div className="glass-card p-6 md:p-8 group relative overflow-hidden">
                <div className="absolute -right-6 -top-6 w-32 h-32 bg-primary/5 rounded-full blur-3xl group-hover:scale-150 transition-transform duration-700"></div>
                <div className="flex items-center gap-5 mb-6 relative">
                    <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center text-primary shadow-inner border border-primary/10">
                        <Wind size={28} />
                    </div>
                    <div>
                        <h3 className="text-slate-400 dark:text-slate-500 text-[10px] font-black uppercase tracking-[0.2em]">Statewide Status</h3>
                        <p className="text-slate-900 dark:text-white font-black text-xl leading-tight mt-0.5">
                            {status.message}
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-3 relative">
                    <span className="text-5xl font-black">{status.emoji}</span>
                    <div className="flex flex-col">
                        <span className="text-slate-400 dark:text-slate-500 font-bold text-[10px] uppercase tracking-wider">Current Condition</span>
                        <span className="text-slate-900 dark:text-white font-black text-lg">{status.condition}</span>
                    </div>
                </div>
                <p className="mt-4 text-xs font-medium text-slate-500 dark:text-slate-400 relative">
                    {monitors && monitors.length > 0 ? `${monitors.length - missing.length} of ${monitors.length} AQI monitors reporting` : 'AirNow has not listed which monitors are reporting this hour'}
                    {missing.length > 0 && <span className="block text-amber-700 dark:text-amber-400 mt-1">Not reporting: {missing.map(m => `${m.siteName} (${m.parameter})`).join(', ')}</span>}
                    {!summary.ozoneSeason && <span className="block mt-1">{OZONE_SEASON_NOTE}</span>}
                </p>
            </div>

            {/* Hotspot Card */}
            <div className="glass-card p-6 md:p-8 group relative overflow-hidden">
                <div className="absolute -right-6 -top-6 w-32 h-32 bg-orange-500/5 rounded-full blur-3xl group-hover:scale-150 transition-transform duration-700"></div>
                <div className="flex items-center gap-5 mb-6 relative">
                    <div className="w-14 h-14 rounded-2xl bg-orange-500/10 flex items-center justify-center text-orange-500 shadow-inner border border-orange-500/10">
                        <Activity size={28} />
                    </div>
                    <div>
                        <h3 className="text-slate-400 dark:text-slate-500 text-[10px] font-black uppercase tracking-[0.2em]">{hotspotLabel}</h3>
                        <p className={`text-slate-900 dark:text-white font-black leading-tight mt-0.5 truncate ${hotspotSites.length > 1 ? 'text-lg' : 'text-xl'} max-w-[180px]`}>
                            {hotspotDisplay}
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-4 relative">
                    <div
                        className="text-3xl font-black px-5 py-2 rounded-2xl shadow-2xl transform group-hover:scale-110 transition-transform duration-300"
                        style={{ 
                            backgroundColor: summary.color,
                            color: summary.textColor,
                            boxShadow: `0 10px 30px -10px ${summary.color}80`
                        }}
                    >
                        {summary.maxAQI ?? '--'}{summary.estimated ? '*' : ''}
                    </div>
                    <div className="flex flex-col">
                        <span className="text-slate-400 dark:text-slate-500 font-bold text-[10px] uppercase tracking-wider">Top Pollutant</span>
                        <span className="text-slate-900 dark:text-white font-black text-lg">{summary.parameter}</span>
                        {summary.estimated && <span className="text-slate-400 dark:text-slate-500 font-bold text-[10px]">* estimate, official AQI not yet published</span>}
                    </div>
                </div>
            </div>

            {/* Health Recommendation Card */}
            <div className="premium-sidebar text-white rounded-[2rem] p-6 md:p-8 shadow-2xl hover:shadow-[0_20px_50px_rgba(11,61,145,0.3)] transition-all group relative overflow-hidden border border-white/10">
                <div className="absolute -right-10 -bottom-10 opacity-10 group-hover:scale-125 group-hover:-rotate-12 transition-all duration-700">
                    <Heart size={180} strokeWidth={1} />
                </div>
                <div className="flex items-center gap-5 mb-4 relative">
                    <div className="w-12 h-12 rounded-2xl bg-white/10 backdrop-blur-md flex items-center justify-center border border-white/10">
                        <ShieldCheck size={24} className="text-sky-300" />
                    </div>
                    <h3 className="font-black text-[10px] uppercase tracking-[0.2em] text-sky-200">Health Advisory</h3>
                </div>
                <p className="text-white/90 text-sm leading-relaxed font-bold relative italic pr-12">
                    &quot;{status.tip}&quot;
                </p>
                <div className="mt-6 flex items-center gap-3 text-[9px] text-sky-300/60 font-black uppercase tracking-[0.3em] relative">
                    <div className="w-8 h-px bg-sky-300/30"></div>
                    Stay Safe, Mississippi
                </div>
            </div>
        </div>
    );
}
