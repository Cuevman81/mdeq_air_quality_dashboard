export interface BurnPermit {
    id: number;
    latitude: number;
    longitude: number;
    county: string;
    acres: number;
    type: string;
    purpose: string;
    dayNight: string;
    date: string;
}

interface ArcGISFeature {
    properties: {
        objectid: number;
        latitude_dd: number;
        longitude_dd: number;
        county?: string;
        burn_acres_estimate?: number;
        burn_type?: string;
        burn_purpose?: string;
        day_night?: string;
        permit_date?: string;
    };
}

// ArcGIS sends its errors as HTTP 200 with an `error` object and no `features`. Throw on those,
// so an outage never reads as a day with no permits.
export function parseBurnPermits(reply: unknown): BurnPermit[] {
    const features = (reply as { features?: ArcGISFeature[] } | null)?.features;
    if (!Array.isArray(features)) throw new Error('Unexpected reply from the MFC permit service');
    return features
        .filter(f => f.properties.latitude_dd && f.properties.longitude_dd)
        .map(({ properties: p }) => ({
            id: p.objectid,
            latitude: p.latitude_dd,
            longitude: p.longitude_dd,
            county: p.county || 'Unknown',
            acres: p.burn_acres_estimate || 0,
            type: p.burn_type || 'Unknown Type',
            purpose: p.burn_purpose || 'Unknown Purpose',
            dayNight: p.day_night || 'Day',
            date: p.permit_date || 'Unknown'
        }));
}
