import type { ReactNode } from "react";
import type { MeetupLink, SharedQuickReview } from "./meetupApi";
import { QuickMeetupPlaces } from "./QuickMeetupPlaces";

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
  if (confirmed) return null;
  if (!review && !needsUpdate) return null;
  const proposal = review?.proposal?.estimatedSpendCents === 0 ? review.proposal : null;
  const mapLink = proposal && "https://www.google.com/maps/search/?" + new URLSearchParams({
    api: "1", query: proposal.coordinates.join(","),
  });

  return <section className="cv-card cv-quick-review" id={sectionId} tabIndex={sectionId ? -1 : undefined}>
    <div className="cv-card-head">
      <h2>Shared meetup plan</h2>
    </div>
    {!review && <p role="status">A reply changed. The host can share a new recommendation.</p>}
    {review && placesConnected && <QuickMeetupPlaces key={review.version} link={link}
      version={review.version} host={isHost} disabled={placesDisabled} onConfirmed={onPlaceConfirmed} />}
    {review && !placesConnected && !proposal && <p role="status">
      {review.issues.some(({ kind }) => kind === "time")
        ? "Review when you can leave and need to finish. Guests can update availability on their invite pages."
        : "Live restaurant recommendations are unavailable right now."}
    </p>}
    {proposal && <div className="cv-rec-primary">
      <h3>{proposal.venue}</h3>
      <p><strong>{proposal.meetingTime} SGT</strong> · {proposal.station}</p>
      <p>{!placesConnected && "Live restaurant search is unavailable. "}This meeting point is free. Travel and any purchases are separate.</p>
      <p><a href={mapLink || undefined} target="_blank" rel="noreferrer">View meeting point on map</a>
        {" · "}<a href="https://www.capitaland.com/sg/malls/plazasingapura/en/concierge.html"
          target="_blank" rel="noreferrer">Mall access and hours</a>
      </p>
      {children ?? <p>Waiting for the host to confirm.</p>}
    </div>}
  </section>;
}
