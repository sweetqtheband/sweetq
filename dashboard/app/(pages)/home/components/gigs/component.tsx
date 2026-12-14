"use client";

import { useId, useState } from "react";
import type { HomeGig } from "../../data";
import { googleMapEmbed, safeUrl } from "../../links";
import MediaDialog from "../media-dialog";
import "./gigs.scss";

type Props = { gigs: HomeGig[]; labels: Record<string, string>; today: string; currentTime: string };

function Gig({ gig, past, labels }: { gig: HomeGig; past: boolean; labels: Record<string, string> }) {
  const date = new Date(`${gig.date.slice(0, 10)}T12:00:00Z`);
  const map = googleMapEmbed(gig.map);
  const tickets = gig.tickets === "free" ? undefined : safeUrl(gig.tickets);
  const event = safeUrl(gig.event);
  const dateParts = new Intl.DateTimeFormat("es", {
    day: "2-digit", month: "short", year: "numeric", timeZone: "UTC",
  }).formatToParts(date);
  const datePart = (type: Intl.DateTimeFormatPartTypes) =>
    dateParts.find((part) => part.type === type)?.value;
  return (
    <article className={`sq-gig${past ? " sq-gig-past" : ""}`}>
      <time dateTime={gig.date.slice(0, 10)} className="sq-gig-date">
        <span className="sq-gig-day">{datePart("day")}</span>
        <span>{datePart("month")}</span>
        <span>{datePart("year")}</span>
      </time>
      <div className="sq-gig-info">
        <h3 title={gig.title || gig.venue}>{gig.title || gig.venue}</h3>
        <p>{[gig.city, gig.hour].filter(Boolean).join(" · ")}</p>
        {gig.title && gig.venue && (map
          ? <MediaDialog src={map} title={labels.map} closeLabel={labels.close} variant="map">{gig.venue}</MediaDialog>
          : <p>{gig.venue}</p>)}
        {!!gig.bands.length && <p className="sq-gig-bands">{gig.bands.map((band, index) => {
          const link = safeUrl(band.link);
          return <span key={band.id}>{index > 0 && " / "}{link
            ? <a href={link} target="_blank" rel="noopener noreferrer">{band.name}</a> : band.name}</span>;
        })}</p>}
        {gig.tickets === "free" && <p className="sq-gig-free">{labels.free}</p>}
      </div>
      <div className="sq-gig-actions">
        {!past && tickets && <a href={tickets} target="_blank" rel="noopener noreferrer">{labels.tickets}<span className="icon-gigs" aria-hidden="true" /></a>}
        {event && <a href={event} target="_blank" rel="noopener noreferrer">{labels.more}</a>}
      </div>
    </article>
  );
}

export default function GigsComponent({ gigs, labels, today, currentTime }: Props) {
  const [expanded, setExpanded] = useState(false);
  const pastId = useId();
  const dateTime = (gig: HomeGig) => `${gig.date.slice(0, 10)}T${/^\d{2}:\d{2}$/.test(gig.hour || "") ? gig.hour : "00:00"}`;
  const now = `${today}T${currentTime}`;
  const valid = gigs.filter((gig) => /^\d{4}-\d{2}-\d{2}$/.test(gig.date) && !Number.isNaN(new Date(`${gig.date}T12:00:00Z`).getTime()));
  const future = valid.filter((gig) => dateTime(gig) >= now).sort((a, b) => dateTime(a).localeCompare(dateTime(b)));
  const past = valid.filter((gig) => dateTime(gig) < now).sort((a, b) => dateTime(b).localeCompare(dateTime(a)));
  return (
    <section className="sq-section sq-gigs">
      <div className="sq-wrapper">
        <h2 className="sq-subtitle">{labels.title}</h2>
        <div className="sq-gigs-list-wrapper">
          {future.length ? <h3 className="sq-gigs-heading">{labels.next}</h3> : <p className="sq-gigs-empty">{labels.empty}</p>}
          <div className="sq-gigs-list">{future.map((gig) => <Gig key={gig.id} gig={gig} past={false} labels={labels} />)}</div>
          {!!past.length && <>
            <div className="sq-gigs-heading-wrapper">
              <h3 className="sq-gigs-heading sq-gigs-heading-past">{labels.past}</h3>
              <button type="button" className="sq-gigs-toggle" aria-expanded={expanded} aria-controls={pastId}
                onClick={() => setExpanded(!expanded)}>{expanded ? labels.hide : labels.show}</button>
            </div>
            <div id={pastId} className={`sq-gigs-list${expanded ? "" : " sq-gigs-list-collapsed"}`}
              onFocusCapture={(event) => {
                if (!expanded && (event.currentTarget.scrollTop > 0 ||
                  event.target.getBoundingClientRect().bottom > event.currentTarget.getBoundingClientRect().bottom)) setExpanded(true);
              }}>
              {past.map((gig) => <Gig key={gig.id} gig={gig} past labels={labels} />)}
            </div>
          </>}
        </div>
      </div>
    </section>
  );
}
