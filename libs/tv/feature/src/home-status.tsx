import { useEffect, useState } from 'preact/hooks';
import { tvLanguage } from '@iptvnator/tv/ui';

const minute = 60_000;
const dateFormat = new Intl.DateTimeFormat(tvLanguage === 'en' ? 'en-GB' : tvLanguage, {
    weekday: 'short', day: '2-digit', month: 'short', year: 'numeric',
});
interface Conditions {
    location?: string;
    temperature?: number;
    icon?: string;
}
let cached: Conditions = {};
let refreshAfter = 0;
let pending: Promise<void> | undefined;

function weatherIcon(code: number, daylight: boolean) {
    if (code === 0) return daylight ? '☀' : '☾';
    if (code <= 2) return daylight ? '⛅' : '☁';
    if (code === 3) return '☁';
    if (code <= 48) return '🌫';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return '❄';
    return code >= 95 ? '⛈' : '🌧';
}

async function readJson(url: string) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
        const response = await fetch(url, { signal: controller.signal, credentials: 'omit' });
        if (!response.ok) throw new Error('Status service unavailable');
        return await response.json();
    } finally {
        clearTimeout(timeout);
    }
}

async function updateConditions() {
    try {
        const geo = await readJson('https://get.geojs.io/v1/ip/geo.json');
        const location = [geo.city, geo.country].filter(value => typeof value === 'string' && value.trim()).join(', ');
        if (!location) throw new Error('Missing location');
        cached = { location };
        const lat = parseFloat(geo.latitude);
        const lon = parseFloat(geo.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('Missing coordinates');
        const forecast = await readJson('https://api.open-meteo.com/v1/forecast?latitude=' +
            lat.toFixed(2) + '&longitude=' + lon.toFixed(2) + '&current=temperature_2m,weather_code,is_day');
        const current = forecast.current;
        if (!Number.isFinite(current?.temperature_2m)) throw new Error('Missing temperature');
        cached = { location, temperature: Math.round(current.temperature_2m),
            icon: Number.isFinite(current.weather_code) ? weatherIcon(current.weather_code, !!current.is_day) : undefined };
        refreshAfter = Date.now() + 30 * minute;
    } catch {
        refreshAfter = Date.now() + 5 * minute;
    }
}

export function HomeStatus() {
    const [now, setNow] = useState(() => new Date());
    const [conditions, setConditions] = useState(cached);
    useEffect(() => {
        let active = true;
        let timer: ReturnType<typeof setTimeout>;
        function tick() {
            const date = new Date();
            setNow(date);
            if (Date.now() >= refreshAfter) {
                if (!pending) pending = updateConditions().finally(() => { pending = undefined; });
                void pending.then(() => { if (active) setConditions(cached); });
            }
            timer = setTimeout(tick, minute - Date.now() % minute);
        }
        tick();
        return () => { active = false; clearTimeout(timer); };
    }, []);
    const hours = now.getHours();
    const clock = String(hours % 12 || 12).padStart(2, '0') + ':' +
        String(now.getMinutes()).padStart(2, '0') + (hours < 12 ? ' AM' : ' PM');
    return <div class="home-status">
        <div class="home-status-left">
            {conditions.location && <><span class="home-location">{conditions.location}</span><i aria-hidden="true">•</i></>}
            <time>{dateFormat.format(now)}</time>
        </div>
        <div class="home-status-right">
            <strong dir="ltr">{clock}</strong>
            {conditions.temperature !== undefined && <><i aria-hidden="true">•</i>
                <span dir="ltr"><span aria-hidden="true">{conditions.icon} </span>{conditions.temperature}°C</span></>}
        </div>
    </div>;
}
