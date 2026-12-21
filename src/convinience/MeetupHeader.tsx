import { useRef } from "react";
import { Play, CalendarCheck, Check, Link2, Vote, X } from "lucide-react";
import brand from "../assets/mark.svg";

function HowItWorks() {
  const dialog = useRef<HTMLDialogElement>(null);
  return <>
    <button className="cv-how-trigger" type="button" aria-haspopup="dialog"
      onClick={() => dialog.current?.showModal()}>How it works</button>
    <dialog className="cv-guide" aria-labelledby="guide-title" ref={dialog}
      onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div>
        <div className="cv-card-head">
          <h2 id="guide-title">How it works</h2>
          <button type="button" aria-label="Close guide" onClick={() => dialog.current?.close()}><X /></button>
        </div>
        <ol>
          <li>
            <CalendarCheck aria-hidden="true" />
            <div><strong>Pick an outing</strong>
              <p>Pair an activity with a meal, or pick a quick meetup for a single stop. You can invite up to five guests.</p>
            </div>
          </li>
          <li>
            <Link2 aria-hidden="true" />
            <div><strong>Share the links</strong>
              <p>Keep your host link and send each guest their own invite. They can reply privately with their availability, budget and preferences.</p>
            </div>
          </li>
          <li>
            <Vote aria-hidden="true" />
            <div><strong>Agree on a plan</strong>
              <p>Review the suggestions together. Everyone approves a two-stop outing, or the host confirms a quick meetup. Then check your route on the group map.</p>
            </div>
          </li>
        </ol>
        <button type="button" className="cv-btn-primary" onClick={() => dialog.current?.close()}>
          Got it <Check size={18} aria-hidden="true" />
        </button>
      </div>
    </dialog>
  </>;
}

export function MeetupHeader({ sample = false, guest = false }: { sample?: boolean; guest?: boolean }) {
  return (
    <header className="cv-header">
      <a className="cv-brand" href="/" aria-label="Count Me In home">
        <img src={brand} width="42" height="42" alt="" />
        Count Me In
      </a>
      <nav aria-label="Main">
        <HowItWorks />
        {!guest && <a className={sample ? "cv-header-link" : "cv-header-link cv-demo-link"} href={sample ? "/" : "/#demo"}>
          {!sample && <Play size={15} fill="currentColor" aria-hidden="true" />}{sample ? "Plan an outing" : "Try the demo"}
        </a>}
      </nav>
    </header>
  );
}
