import type { ReactNode } from "react";
import type { MeetupLink, SharedQuickReview } from "./meetupApi";
import { QuickMeetupPlaces } from "./QuickMeetupPlaces";

const dollars = new Intl.NumberFormat("en-SG", {
  style: "currency", currency: "SGD", currencyDisplay: "narrowSymbol", minimumFractionDigits: 0, maximumFractionDigits: 2,
});

export function QuickMeetupReview({ review, needsUpdate, confirmed, sectionId, link, placesConnected, isHost = false,
  placesDisabled = false, onPlaceConfirmed, children }: {
  review?: SharedQuickReview;
  needsUpdate?: boolean;
  confirmed?: boolean;
  sectionId?: string;
  link: MeetupLink;
  placesConnected?: boolean;
  isHost?: boolean;
  placesDisabled?: boolean;
  onPlaceConfirmed?: () => void;
  children?: ReactNode;
}) {
  if (confirmed && !review?.issues.length) return null;
  if (!review && !needsUpdate) return null;
  const proposal = review?.proposal;
  const issues = review?.issues ?? [];
  const free = proposal?.estimatedSpendCents === 0;
  const mapLink = proposal && "https://www.google.com/maps/search/?" + new URLSearchParams({
    api: "1", query: proposal.coordinates.join(","),
  });

  return <section className="cv-card cv-quick-review" id={sectionId} tabIndex={sectionId ? -1 : undefined}>
    <div className="cv-card-head">
      <h2>{confirmed ? "Why this meeting point?" : "Shared meetup plan"}</h2>
    </div>
    {!review && <p role="status">A reply changed. The host can share a new recommendation.</p>}
    {review && placesConnected && !confirmed && <QuickMeetupPlaces key={review.version} link={link}
      version={review.version} host={isHost} disabled={placesDisabled} onConfirmed={onPlaceConfirmed} />}
    {issues.length > 0 && <div className="cv-slim-result">
      {!confirmed && <h3>{placesConnected ? "Limits of the built-in options" : "What’s blocking the plan"}</h3>}
      {issues.map((issue) => issue.kind === "time"
        ? <p key={issue.kind}><strong>Availability and travel.</strong> There’s no shared hour after allowing time to get there.</p>
        : <p key={issue.kind}><strong>Budget.</strong>{" "}
          {issue.fitsSchedule
            ? "The cheapest paid spot that fits everyone’s schedule is "
            : "Paid spots in this planner start at "}
          S{dollars.format(issue.minimumSpendCents / 100)} per person, above at least one budget cap.
        </p>)}
    </div>}
    {review && !proposal && <p role="status">
      {issues.some((issue) => issue.kind === "time")
        ? "Review when you can leave and need to finish. Guests can update availability on their invite pages."
        : "Try a different time for a free meeting point, or review your own budget if you have room to change it."}
    </p>}
    {proposal && !confirmed && <div className="cv-rec-primary">
      {placesConnected && <p className="cv-quick-place-source">{free ? "Free meetup option" : "Sample meetup option"}</p>}
      <h3>{proposal.venue}</h3>
      <p><strong>{proposal.meetingTime} SGT</strong> · {proposal.station}</p>
      <p>{free ? "Free meeting point. Travel and any purchases are separate."
        : <>Fits everyone’s submitted schedule and budget. Estimated venue cost S{dollars.format(proposal.estimatedSpendCents / 100)} per person.</>}</p>
      <p><a href={mapLink || undefined} target="_blank" rel="noreferrer">View meeting point on map</a>
        {free && <>{" · "}<a href="https://www.capitaland.com/sg/malls/plazasingapura/en/concierge.html"
          target="_blank" rel="noreferrer">Mall access and hours</a></>}
      </p>
      {children ?? <p>Waiting for the host to confirm.</p>}
    </div>}
  </section>;
}
