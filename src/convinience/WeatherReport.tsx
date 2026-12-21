import type { useTravelWeather } from "./useTravelWeather";
import "./weather.css";

type Sky = "clear" | "partly" | "cloudy" | "rain" | "thunder" | "haze" | "wind" | "unknown";

export function skyFor(text: string): Sky {
  if (/thunder|lightning/i.test(text)) return "thunder";
  if (/rain|showers?|drizzle/i.test(text)) return "rain";
  if (/haz[ey]|mist|fog|smok/i.test(text)) return "haze";
  if (/wind|breez/i.test(text)) return "wind";
  if (/partly|passing cloud/i.test(text)) return "partly";
  if (/cloud|overcast/i.test(text)) return "cloudy";
  if (/fair|sunny|clear|fine|warm/i.test(text)) return "clear";
  return "unknown";
}

export function isWet(text: string) {
  const sky = skyFor(text);
  return sky === "rain" || sky === "thunder";
}

function Face({ worry = false }: { worry?: boolean }) {
  return <g stroke="var(--cv-ink)" strokeWidth="3.2" fill="none">
    <g stroke="none" fill="var(--cv-ink)">
      <ellipse cx="-10" cy="-5" rx="2.9" ry="5.8" />
      <ellipse className="cv-weather-eye" cx="10" cy="-5" rx="2.9" ry="5.8" />
      <path fill="#ff91a5" d="M-21 3q5-5 10 0q-4 6-10 0M12 3q5-5 10 0q-4 6-10 0" />
    </g>
    <path d={worry ? "M-6 10Q0 4 6 9" : "M-8 4Q-1 16 8 4"} />
  </g>;
}

function WeatherArt({ sky, night, waiting }: { sky: Sky; night: boolean; waiting: boolean }) {
  const clear = sky === "clear";
  const shower = sky === "rain" || sky === "thunder";
  const unknown = sky === "unknown";
  return <svg className="cv-weather-art" aria-hidden="true" viewBox="0 0 200 150"
    fill="none" stroke="var(--cv-ink)" strokeWidth="3.2" strokeLinejoin="round" strokeLinecap="round">
    <g fill="#ffdb49" strokeWidth="2.4">
      <path d="M24 32Q25 44 35 45Q25 46 24 59Q22 46 13 45Q23 43 24 32Z" />
      <path d="M168 89Q169 103 181 104Q169 106 168 119Q166 105 156 104Q167 102 168 89Z" />
    </g>
    <path d="M25 107l-9 4m16 5-5 8M168 52l10-5m-7 15 13 1" />
    {(clear || sky === "partly") && <g transform={clear ? "translate(98 75) rotate(-9)" : "translate(123 53) rotate(9) scale(.81)"}>
      {night ? <>
        <path fill="#ffdc51" d="M10-46C-26-19-6 23 40 17C17 67-57 46-48-9Q-38-49 10-46Z" />
        <path fill="#fff" d="M28-36l3 10 11 4-11 3-4 11-3-11-10-4 10-3Z" />
        <path d="M-35 0q3 6 7 1m6-3q4 6 7 1m-13 12q5 5 11 0" />
      </> : <>
        <g className="cv-sun-rays">
          {Array.from({length: 12}, (_, i) => <path key={i} transform={`rotate(${i * 30})`}
            strokeWidth="4.4" d={i % 2 ? "M0-50l-1-10" : "M0-50l2-15"} />)}
        </g>
        <circle fill="#ff9c44" r="42" />
        <circle cx="-2" cy="-3" r="39" fill="#ffda44" stroke="none" />
        <g transform="translate(1 -4) scale(1.38)"><Face /></g>
      </>}
    </g>}
    {!clear && <g className="cv-cloud-bob">
      <g transform={sky === "partly" ? "translate(3 27) scale(.84)" : "translate(0 -4)"}>
        {sky === "cloudy" && <path d="M100 48c4-37 49-32 53-5 25-3 26 35 7 36h-57Z" fill="#95aaff" />}
        <path d="M59 104C29 104 24 63 53 58C48 35 75 25 88 39C101 8 151 20 146 62C172 64 169 100 144 102Q104 107 59 104Z"
          fill={shower ? "#a6b7ff" : "#fffef8"} />
        <path d="M40 85Q46 96 63 95Q94 98 142 94Q155 94 161 82Q160 100 141 101Q105 105 59 102Q44 101 40 85Z"
          stroke="none" fill={shower ? "#748aff" : "#dbe3ff"} />
        <path d="M62 52q3-11 15-9" stroke={shower ? "#eef1ff" : "#dbe3ff"} strokeWidth="5" />
        <g transform="translate(99 71) rotate(-6)"><Face worry={sky === "thunder" || unknown} /></g>
        {unknown && <g transform="translate(147 35) rotate(10)">
          <circle r="21" fill="#ffda44" />
          {waiting ? <path strokeWidth="5" d="M-9 0h.1M0 0h.1M9 0h.1"/> :
            <path strokeWidth="4.1" d="M-7-6C-6-15 10-12 6-3C5 0 0 0 0 4M0 11h.2" />}
        </g>}
      </g>
      {shower && <>
        {[58,80,104,128,148].map((x, i) => sky === "thunder" && i === 2 ? null :
          <path key={x} className="cv-weather-drop" style={{ animationDelay: `-${i * .23}s` }}
            d={`M${x} ${i % 2 ? 117 : 111}l-10 18`} stroke="#253dd1" strokeWidth="5.6" />)}
        {sky === "thunder" && <path d="M101 89L85 118H98L90 144L120 108H106L118 89Z" fill="#ffda44" />}
      </>}
      {sky === "wind" && <path d="M57 116h70c13 0 13-12 4-11M72 125h34c11 0 9 12 1 11" />}
      {sky === "haze" && <path d="M46 111h58m11 0h25m-78 10h96m-79 10h41" stroke="#91704c" strokeWidth="4" />}
    </g>}
  </svg>;
}

// A skyline in the same blue linework as the home illustration.
function Skyline() {
  return <svg className="cv-weather-city" aria-hidden="true" viewBox="0 0 428 112" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
    <path d="M1 110h425M15 101V84h19v17m4-1V70h18v31M112 99V73h14v26m7 1V54h19v47m9 1V80h12v21m7-1V63h14v37M321 102V78h14v23m4-1V58h16v43m6-1V46h18v55m6 0V75h22v24" />
    <path d="M45 77v15m5-15v15m89-30v24m6-24v24m223-32v34m5-34v34M78 103l13-41 12 41M67 105h46" />
    <circle cx="91" cy="62" r="34"/>
    {Array.from({length:10}, (_, i) => <g key={i} transform={`rotate(${36*i} 91 62)`}>
      <path d="M91 62V28" strokeWidth="1" /><circle cx="91" cy="26" r="3.5" fill="var(--weather-bg)" />
    </g>)}
    <path d="M241 99q8-17 20-4q2-16 18-10q5-11 15-4l7-38h13l-3 41m-27-5 5-36h-14l-7 41m46-41 12 55m-32-56 2 31m-13-40 6-10m3 10 7-8m-40 8q44 3 74-7q-3 12-10 15l-51 4q-10-3-13-12Z" />
    <path d="M12 58q-4-7 5-8q1-10 11-7q8-15 18 0q12-2 10 8ZM370 25q-4-6 6-6q4-14 15-7q10-6 12 6q10 0 9 6Z" />
    <path d="M6 107q-3-11 10-10q6-15 20-5q14-4 15 8q8-5 18 3m59 0q4-14 16-10q5-15 19-5q9-4 14 6q13-4 18 9m104-2q6-18 18-8q13-20 24-1q15-6 17 7q9-6 15 1q5-17 22-7q16-8 24 12" fill="var(--weather-bg)" />
  </svg>;
}

function Report({ label, headline, context, note, sky, night, waiting = false }: {
  label: string; headline: string; context?: string; note?: string; sky: Sky; night: boolean; waiting?: boolean;
}) {
  return <div className="cv-weather-wrap">
    <article className="cv-weather" data-sky={sky} data-night={night} role="status" aria-atomic="true">
      <div className="cv-weather-copy">
        <span>{label}</span>
        <strong>{headline}</strong>
        {context && <small>{context}</small>}
        {note && <p>{note}</p>}
      </div>
      <div className="cv-weather-picture">
        <Skyline />
        <WeatherArt sky={sky} night={night} waiting={waiting} />
      </div>
    </article>
  </div>;
}

export function WeatherReport({ weather, loading }: ReturnType<typeof useTravelWeather>) {
  const sky = skyFor(weather?.text ?? "");
  const label = !weather ? "Weather · NEA" : weather.atMeetup ? "Meetup forecast · NEA" : "Weather now · NEA";
  const note = weather?.atMeetup && isWet(weather.text) ? "Bring an umbrella and use sheltered links."
    : weather && !weather.atMeetup && weather.future ? "No forecast yet for your meetup." : undefined;
  return <Report label={label} sky={sky} night={weather?.night ?? false} waiting={loading}
    headline={weather?.text ?? (loading ? "Checking the forecast…" : "Forecast unavailable")}
    context={weather ? `${weather.area} · Until ${weather.validUntil} SGT` :
      loading ? undefined : "Check again closer to your meetup."}
    note={note} />;
}

export function SampleWeather({ disrupted, banner }: { disrupted: boolean; banner: string }) {
  return <Report label="Simulated weather" sky={disrupted ? "thunder" : "partly"} night
    headline={disrupted ? "Heavy thundery showers" : "Warm evening"}
    context={disrupted ? "The venue is indoors. Bring an umbrella for uncovered walks." : banner} />;
}
