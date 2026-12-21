import friends from "../assets/friends.webp";

export function Introduction() {
  return (
    <section className="cv-intro" aria-labelledby="cv-hero-heading">
      <h1 id="cv-hero-heading">
        Make plans
        <svg className="cv-rays" viewBox="0 0 60 62" aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="6">
          <path d="M6 27Q9 13 10 6M23 37Q34 24 44 16M30 54Q43 51 54 52" />
        </svg>
        <br />that <span>stick.
          <svg viewBox="0 0 243 23" className="cv-underline" aria-hidden="true" preserveAspectRatio="none">
            <path d="M5 17C68 0 172 3 237 12C176 8 116 12 74 19" />
          </svg>
        </span>
      </h1>
      <p>Plan a group outing in Singapore. Find a time, place and activity that work for everyone.</p>
      <img className="cv-friends" src={friends} alt="Three friends skipping past the Singapore skyline"
        fetchPriority="high" width="1274" height="728" />
    </section>
  );
}

// Small hand-drawn spot illustrations share the headline's ink and accent colours.
export function PlanIcon({ outing }: { outing: boolean }) {
  return <svg viewBox="0 0 68 50" aria-hidden="true" className="cv-choice-art"
    fill="none" stroke="var(--cv-ink)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    {outing ? <>
      <g transform="rotate(-20 24 22)">
        <path d="M7 8H40V15Q33 18 40 23V31H7V23Q14 18 7 15Z" fill="#ff9abd" />
        <path d="M31 8V11M31 16V19M31 24V26M31 30V31" strokeWidth="1.6" />
        <path d="M21 13L23 17L27 18L24 21L24 25L20 23L16 25L17 21L14 18L19 17Z" fill="white" strokeWidth="1.6" />
      </g>
      <g transform="rotate(14 44 30)">
        <path d="M29 17Q44 9 58 17L45 44Q44 47 42 44Z" fill="#ffda4a" />
        <path d="M29 20C23 23 22 15 27 13Q43 5 59 12C64 14 63 21 58 19Q43 14 29 20Z" fill="#ffa150" />
        <g fill="#ff6646" strokeWidth="1.6">
          <circle cx="38" cy="23" r="3.1" /><circle cx="50" cy="21" r="3.4" /><circle cx="43" cy="33" r="3.2" />
        </g>
      </g>
      <path d="M21 35L17 39M28 38L27 43" />
    </> : <>
      <g transform="rotate(12 32 25)">
        <path d="M17 14H46L43 42Q33 46 21 42Z" fill="#ff9abc" />
        <path d="M17 12L19 6Q32 3 45 6L47 12Z" fill="#fffafa" />
        <path d="M15 11Q34 9 48 11L49 16Q32 14 14 16Z" fill="#fffafa" />
        <ellipse cx="32" cy="29" rx="9.3" ry="9" fill="#ffcf35" strokeWidth="1.6" />
        <path d="M30 26V28M34 26V28M29 31Q32 35 35 31" strokeWidth="1.8" />
      </g>
      <path d="M54 25Q54 31 48 32Q54 32 54 39Q55 33 61 32Q55 31 54 25Z" fill="#ffcf35" strokeWidth="1.6" />
      <path d="M12 12L7 9M11 18H5" />
    </>}
  </svg>;
}

export function Smiley() {
  return <svg className="cv-smiley" viewBox="0 0 80 80" aria-hidden="true" fill="var(--cv-ink)">
    <circle cx="40" cy="40" r="37" fill="#fff" />
    <circle cx="40" cy="40" r="33" fill="#ffda44" stroke="currentColor" strokeWidth="2.4" />
    <ellipse cx="32" cy="33" rx="3.15" ry="7.3" />
    <ellipse className="cv-blink" cx="48" cy="33" rx="3.15" ry="7.3" />
    <path d="M22 45C27 64 53 64 58 45M19 46L25 44M55 44L61 46" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
  </svg>;
}
