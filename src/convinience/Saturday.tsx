import { lazy, Suspense, useEffect, useMemo, useRef } from "react";
import { CalendarDays, Check, CheckCircle2, Clock3, MapPin, Palette, RotateCcw, Sparkles, TrainFront, Users, Utensils, Vote } from "lucide-react";
import { MeetupHeader } from "./MeetupHeader";
import { computeConfirmedMeetup } from "../demo/engine.js";
import type { ConfirmedMeetupView } from "./contract";
import plan from "../demo/saturday.json";
import opening from "../assets/opening.webp";
import painting from "../assets/painting.webp";
import dinner from "../assets/dinner-v3.webp";
import station from "../assets/station.webp";
import portraits from "../assets/portraits.webp";
import "./saturday.css";

const JourneyMap = lazy(() => import("./GroupJourneyMap").then(m => ({default:m.GroupJourneyMap})));
const steps = ["Saturday", "Vote", "Dinner", "Approve", "Meet up", "Delay", "Backup", "Together"];
const routes = ["", "vote", "dinner", "approve", "meet", "delay", "backup", "together"];
const titles = ["Free on Saturday?", "Cast the last vote.", "Painting wins!", "Same class. Less cash.", "Meet at Exit A.", "Train delayed!", "Two minutes early.", "Everyone made it."];
const art = [opening, painting, painting, dinner, station, station, station, dinner];
const friends = plan.members.map(([name, startingArea, availabilityStart], i) => ({
  id: "demo-" + i, name, startingArea, availabilityStart, leaveBy:availabilityStart, shareLiveEta: true,
}));
const money = (amount: number) => "S$" + (amount / 100).toFixed(2);
const saved = plan.total - plan.revisedTotal;

function Bubble({who, children}: { who: number; children: string }) {
  return <div className={"story-msg story-who-" + who}>
    <span aria-hidden="true" className="story-face" style={{backgroundImage:"url("+portraits+")"}} />
    <div><b>{friends[who].name}</b>{children}</div>
  </div>;
}

// A reproducible sample of the real outing review, kept in sync by the Worker rehearsal.
// The URL only holds story choices. No invitation, message or shared plan is created.
export default function Saturday({fragment}: {fragment: string}) {
  const [, route = "", pick] = fragment.split("/");
  const step = Math.max(0, routes.indexOf(route));
  const gallery = pick === "gallery";
  const link = (index: number, other = gallery) => "/#demo" + (index ? "/" + routes[index] : "") + (other && index >= 2 ? "/gallery" : "");
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => { head.current?.focus({preventScroll:true}); }, [step]);
  const travel = useMemo(() => ({
    ...computeConfirmedMeetup({
      venueId:plan.venueId, meetingTime:plan.time, participants:friends,
      scenarioId:step >= 5 ? "rain_mrt_disruption" : "normal_evening", useBackupRoute:step >= 6,
    }) as ConfirmedMeetupView,
    venueName: plan.meeting,
  }), [step]);
  const you = travel.participantCards[0];
  const map = step === 4 || step === 6;
  const cta = (label: string) => <a className="cv-btn-primary story-action" href={link(step+1)}>{label}</a>;
  const chat = [
    <Bubble who={0}>Anyone free on Saturday?</Bubble>,
    <Bubble who={2}>Can we do something besides dinner?</Bubble>,
    <Bubble who={1}>Can we make dinner a little cheaper?</Bubble>,
    <Bubble who={2}>We’re still painting, right?</Bubble>,
    <Bubble who={1}>See you at Dhoby Ghaut!</Bubble>,
    <Bubble who={0}>My train’s delayed. Give me a sec!</Bubble>,
    <Bubble who={0}>Found a shortcut. See you at Exit A!</Bubble>,
    <Bubble who={1}>Same time next week?</Bubble>,
  ];
  return <div className="cv-shell story">
    <MeetupHeader sample />
    <main>
      <div className="story-top">
        <strong><Users size={17}/> Five friends <span>·</span> Demo</strong>
        <a href="/#sample/five">Explore sample maps</a>
      </div>
      <nav className="story-progress" aria-label="Outing story">
        {steps.map((label,i)=><a key={label} aria-label={label} title={label} href={link(i)}
          aria-current={step===i?"step":undefined} className={i<=step?"past":""}/>)}
      </nav>
      <div className="story-spread" key={step}>
        <div className="story-scene">
          <div className="story-picture">
            <img className="story-illustration" src={art[step]} alt="" fetchPriority="high" />
            <span className="story-date"><CalendarDays size={17}/> Saturday in Singapore</span>
          </div>
          <div className="story-lines">{chat[step]}
            {step===0 && <Bubble who={1}>Yeah, after six!</Bubble>}
            {step===0 && <Bubble who={2}>I’d love to paint!</Bubble>}
            {step===3 && <Bubble who={0}>Yep! Just swapping the pizza.</Bubble>}
            {step===7 && <Bubble who={2}>Count me in!</Bubble>}
          </div>
        </div>
        <section className="story-content" aria-labelledby="story-title">
          <div className="story-kicker">{steps[step]} <span>·</span> {step + 1} of {steps.length}</div>
          <h1 id="story-title" tabIndex={-1} ref={head}>{titles[step]}</h1>
          {step===0 && <>
            <p>Four friends replied through private links. You’re the host. Find a plan that fits everyone.</p>
            <ul className="story-facts">
              <li><Users/> 5 replies, including yours</li>
              <li><Clock3/> Free together from 6:15 to 9:15 pm</li>
              <li><Utensils/> Activity and dinner under S${plan.budget/100} each</li>
            </ul>
            {cta("See the shortlist")}
          </>}
          {step===1 && <>
            <p>Both plans fit the group. Pick your favourite to reveal everyone’s votes.</p>
            <div className="story-ballot">
              <a href={link(2,false)}><Palette/><span><b>{plan.activity}</b>{plan.meal}</span><strong>{money(plan.total)}</strong></a>
              <a href={link(2,true)}><Vote/><span><b>{plan.alternative}</b>Malaysian hawker meal</span><strong>{money(plan.alternateTotal)}</strong></a>
            </div>
            <small>Estimated cost per person, including travel.</small>
          </>}
          {step===2 && <>
            <p>{gallery?"You voted for the gallery. Three friends picked painting.":"You and three friends picked painting."} Can you keep the activity and spend less on dinner?</p>
            {["Art and pizza","Gallery and hawker meal"].map((label,i)=>{
              const count=i?(gallery?2:1):(gallery?3:4);
              return <div className="story-tally" key={label}><b>{label}</b><strong>{count}/5</strong><div><i style={{width:20*count+"%"}}/></div></div>;
            })}
            {cta("Find a cheaper dinner")}
          </>}
          {step===3 && <>
            <p>The art session stays at 6:45 pm. A food hall dinner saves <b>S${saved/100} each</b>.</p>
            <div className="story-receipt">
              <div><span>Art + pizza</span><s>{money(plan.total)}</s></div>
              <div><b>Art + food hall</b><strong>{money(plan.revisedTotal)}</strong></div>
              <div><Sparkles size={18}/> S${saved*friends.length/100} saved across the group</div>
            </div>
            <small>Estimated costs · Four friends approved. You’re last.</small>
            {cta("Approve the new plan")}
          </>}
          {step===4 && <>
            <p>All five approved. Here’s your trip from <b>one-north</b>. Everyone chose to share their station in this example.</p>
            <ul className="story-facts">
              <li><TrainFront/> Leave at 6:16 pm</li>
              <li><MapPin/> {plan.meeting}</li>
              <li><Clock3/> Meet at 6:45 pm</li>
            </ul>
            {cta("Simulate an MRT delay")}
          </>}
          {step===5 && <>
            <p>A simulated <b>{travel.disruptionAlert.delayMinutes}-minute Circle Line delay</b> puts you behind. Walk to Buona Vista and change at Outram Park instead.</p>
            <div className="story-times"><div>Delayed ETA<b>{you.eta}</b></div><div>Backup ETA<b>{you.backupEta}</b></div></div>
            {cta("Use backup route")}
          </>}
          {step===6 && <>
            <p>You’ll reach Exit A at <b>{you.eta} SGT</b>. That saves {you.backupSavesMinutes} minutes in this simulation.</p>
            <ol className="story-route"><li>Walk to Buona Vista</li><li>Change at Outram Park</li><li>Dhoby Ghaut · Exit A</li></ol>
            {cta("Join your friends")}
          </>}
          {step===7 && <>
            <p>Five friends, a painting session and dinner. One small change saved S${saved*friends.length/100} and a backup route kept the evening on track.</p>
            <ul className="story-facts"><li><CheckCircle2/> All five approved</li><li><Check/> {money(plan.revisedTotal)} each, estimated</li></ul>
            <a className="cv-btn-primary story-action" href="/">Plan your own outing</a>
          </>}
          <div className="story-foot">
            {step>0 && <a href={link(step-1)}>Back</a>}
            {map && <a href="#cv-group-journey" onClick={event=>{
              event.preventDefault();document.getElementById("cv-group-journey")?.focus();
            }}>View group map</a>}
            {step>0 && <a href="/#demo"><RotateCcw size={15}/> Replay</a>}
            {!step && <small>Sample replies only. No invites sent.</small>}
          </div>
        </section>
      </div>
      {map && <div className="story-map"><Suspense fallback={<p role="status">Drawing five routes…</p>}>
        <JourneyMap travel={travel} participants={friends} focusOnMount={false} useSampleTimes/>
      </Suspense></div>}
    </main>
  </div>;
}
