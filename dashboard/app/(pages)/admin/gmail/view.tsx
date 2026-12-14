"use client";

import {
  Button,
  Column,
  Grid,
  InlineNotification,
  Section,
  Tile,
} from "@carbon/react";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { ChevronRight } from "@carbon/react/icons";
import { Panel } from "@/app/components";
import { Auth } from "@/app/services/auth";
import "./page.scss";

type EmailItem = {
  _id: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  sendStatus: string;
  deliveryStatus: string;
  preparedAt: string;
  openCount?: number;
  clickCount?: number;
  openTrackingEnabled?: boolean;
  clickTrackingEnabled?: boolean;
};

type PageResult = {
  items: EmailItem[];
  has_more: boolean;
  next_cursor: string | null;
};

type AdminData = {
  emails: PageResult;
  stats: Record<string, number | null>;
};

type EventItem = {
  type: string;
  occurredAt: string;
  reliability?: string;
};

type LinkItem = { url: string; clicks: number; lastClickedAt: string | null };
type DetailResponse = { events: { items: EventItem[]; next_cursor: string | null }; links: LinkItem[] };
type Request = (url: string, init?: RequestInit) => Promise<DetailResponse>;
type DetailHandle = { refresh: () => void };

const EmailDetails = forwardRef<DetailHandle, {
  email: EmailItem;
  request: Request;
  translations: Record<string, string>;
}>(function EmailDetails({ email, request, translations }, ref) {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [links, setLinks] = useState<LinkItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  const load = useCallback(async (next?: string) => {
    const id = ++requestId.current;
    setLoading(true);
    setError("");
    try {
      const query = new URLSearchParams({ emailId: email._id });
      if (next) query.set("cursor", next);
      const data = await request(`/api/email/admin?${query}`);
      if (requestId.current !== id) return;
      setEvents((current) => next ? [...current, ...data.events.items] : data.events.items);
      setCursor(data.events.next_cursor);
      setLinks(data.links);
    } catch (requestError) {
      if (requestId.current === id) {
        setError(requestError instanceof Error ? requestError.message : translations.loadError);
      }
    } finally {
      if (requestId.current === id) setLoading(false);
    }
  }, [email._id, request, translations.loadError]);

  useImperativeHandle(ref, () => ({ refresh: () => void load() }), [load]);
  useEffect(() => {
    const sequence = requestId;
    const id = ++sequence.current;
    const query = new URLSearchParams({ emailId: email._id });
    request(`/api/email/admin?${query}`)
      .then((data) => {
        if (requestId.current !== id) return;
        setEvents(data.events.items);
        setCursor(data.events.next_cursor);
        setLinks(data.links);
      })
      .catch((requestError: unknown) => {
        if (requestId.current === id) {
          setError(requestError instanceof Error ? requestError.message : translations.loadError);
        }
      })
      .finally(() => {
        if (requestId.current === id) setLoading(false);
      });
    return () => { sequence.current++; };
  }, [email._id, request, translations.loadError]);

  const date = (value?: string | null) => value ? new Date(value).toLocaleString() : "—";
  const label = (prefix: string, value: string) => translations[`${prefix}_${value}`] ?? value;

  return (
    <section id={`gmail-detail-${email._id}`} className="fields gmail-dashboard__events">
      <h2>{email.subject || "—"}</h2>
      <p>{translations.resourceNote}</p>
      {error ? <InlineNotification kind="error" lowContrast title={error} hideCloseButton /> : null}
      {links.length ? (
        <>
          <h3>{translations.trackedLinks}</h3>
          <div className="gmail-dashboard__table-wrap">
            <table className="cds--data-table cds--data-table--compact">
              <thead><tr><th>URL</th><th>{translations.clicks}</th><th>{translations.lastClick}</th></tr></thead>
              <tbody>
                {links.map((link) => (
                  <tr key={link.url}>
                    <td>{link.url}</td>
                    <td>{link.clicks}</td>
                    <td>{date(link.lastClickedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
      <h3>{translations.events}</h3>
      <div className="gmail-dashboard__table-wrap">
        <table className="cds--data-table cds--data-table--compact">
          <thead>
            <tr>
              <th>{translations.eventType}</th>
              <th>{translations.occurredAt}</th>
              <th>{translations.reliability}</th>
            </tr>
          </thead>
          <tbody>
            {events.map((event, index) => (
              <tr key={`${event.type}-${event.occurredAt}-${index}`}>
                <td>{label("event", event.type)}</td>
                <td>{date(event.occurredAt)}</td>
                <td>{event.reliability ? label("reliability", event.reliability) : "—"}</td>
              </tr>
            ))}
            {!events.length && !loading && !error ? <tr><td colSpan={3}>{translations.noEvents}</td></tr> : null}
          </tbody>
        </table>
      </div>
      {loading ? <p>{translations.loading}</p> : null}
      {cursor ? (
        <Button kind="ghost" disabled={loading} onClick={() => void load(cursor)}>
          {translations.loadMore}
        </Button>
      ) : null}
    </section>
  );
});

export default function GmailView({ translations }: Readonly<{ translations: Record<string, string> }>) {
  const [emails, setEmails] = useState<EmailItem[]>([]);
  const [stats, setStats] = useState<Record<string, number | null>>({});
  const [page, setPage] = useState<PageResult | null>(null);
  const detailRef = useRef<DetailHandle>(null);
  const selectionVersion = useRef(0);
  const [selectedEmail, setSelectedEmail] = useState<EmailItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const request = useCallback(async (url: string, init?: RequestInit) => {
    if (!(await Auth.isAuth())) throw new Error(translations.loadError);
    const headers = new Headers(init?.headers);
    headers.set("Authorization", Auth.bearer);
    const response = await fetch(url, { ...init, headers, cache: "no-store" });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error(body?.error || translations.loadError);
    return body;
  }, [translations.loadError]);

  const applyData = useCallback((data: AdminData, append = false) => {
    setEmails((current) => append ? [...current, ...data.emails.items] : data.emails.items);
    setPage(data.emails);
    setStats(data.stats ?? {});
  }, []);

  const loadData = useCallback(async (cursor?: string, append = false) => {
    setLoading(true);
    setError("");
    try {
      const query = new URLSearchParams({ limit: "25" });
      if (cursor) query.set("cursor", cursor);
      const data: AdminData = await request(`/api/email/admin?${query}`);
      applyData(data, append);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : translations.loadError);
    } finally {
      setLoading(false);
    }
  }, [applyData, request, translations.loadError]);

  useEffect(() => {
    let active = true;
    request("/api/email/admin?limit=25")
      .then((data: AdminData) => {
        if (!active) return;
        applyData(data);
      })
      .catch((requestError: unknown) => {
        if (active) setError(requestError instanceof Error ? requestError.message : translations.loadError);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applyData, request, translations.loadError]);

  const toggleDetails = (email: EmailItem) => {
    selectionVersion.current++;
    setSelectedEmail((current) => current?._id === email._id ? null : email);
  };

  const percent = (value: number | null | undefined) =>
    value === null || value === undefined ? "—" : `${Math.round(value * 100)}%`;
  const date = (value?: string | null) => value ? new Date(value).toLocaleString() : "—";
  const recipientText = (email: EmailItem) => [...email.to, ...email.cc, ...email.bcc].join(", ");
  const label = (prefix: string, value: string) => translations[`${prefix}_${value}`] ?? value;

  const detailContent = useMemo(() => selectedEmail ? (
    <EmailDetails key={selectedEmail._id} ref={detailRef} email={selectedEmail} request={request} translations={translations} />
  ) : null, [selectedEmail, request, translations]);
  const panelVersion = selectionVersion.current;

  return (
    <Section className="gmail-dashboard">
      <Grid>
        <Column sm={4} md={8} lg={16}>
          <div className="gmail-dashboard__heading">
            <div>
              <h1>{translations.title}</h1>
              <p>{translations.subtitle}</p>
            </div>
            <Button kind="secondary" onClick={() => {
              void loadData();
              detailRef.current?.refresh();
            }} disabled={loading}>
              {translations.refresh}
            </Button>
          </div>
        </Column>
        {error ? (
          <Column sm={4} md={8} lg={16}>
            <InlineNotification kind="error" lowContrast title={error} hideCloseButton />
          </Column>
        ) : null}
        <Column sm={4} md={8} lg={16}>
          <Tile className="gmail-dashboard__stats">
            <h2>{translations.stats}</h2>
            <div className="gmail-dashboard__stats-grid">
              <span>{translations.sent}<strong>{stats.sent ?? 0}</strong></span>
              <span>{translations.opened}<strong>{stats.opened ?? 0}</strong></span>
              <span>{translations.clicked}<strong>{stats.clicked ?? 0}</strong></span>
              <span>{translations.openRate}<strong>{percent(stats.openRate)}</strong></span>
              <span>{translations.clickRate}<strong>{percent(stats.clickRate)}</strong></span>
            </div>
          </Tile>
        </Column>
        <Column sm={4} md={8} lg={16}>
          <Tile className="gmail-dashboard__emails">
            <h2>{translations.emails}</h2>
            {loading ? <p>{translations.loading}</p> : null}
            <div className="gmail-dashboard__table-wrap">
              <table className="cds--data-table cds--data-table--compact">
                <thead>
                  <tr>
                    <th>{translations.subject}</th>
                    <th>{translations.recipients}</th>
                    <th>{translations.preparedAt}</th>
                    <th>{translations.sendStatus}</th>
                    <th>{translations.opens}</th>
                    <th>{translations.clicks}</th>
                  </tr>
                </thead>
                <tbody>
                  {emails.map((email) => {
                    const expanded = selectedEmail?._id === email._id;
                    return (
                        <tr key={email._id} className="gmail-dashboard__email-row" onClick={() => toggleDetails(email)}>
                          <td>
                            <Button
                              kind="ghost"
                              size="sm"
                              aria-expanded={expanded}
                              aria-controls={expanded ? `gmail-detail-${email._id}` : undefined}
                            >
                              <ChevronRight aria-hidden="true" />
                              {email.subject || "—"}
                            </Button>
                          </td>
                          <td>{recipientText(email)}</td>
                          <td>{date(email.preparedAt)}</td>
                          <td>{label("status", email.sendStatus)}</td>
                          <td>{email.openTrackingEnabled || email.openCount ? email.openCount ?? 0 : "—"}</td>
                          <td>{email.clickTrackingEnabled || email.clickCount ? email.clickCount ?? 0 : "—"}</td>
                        </tr>
                    );
                  })}
                  {!loading && !emails.length ? <tr><td colSpan={6}>{translations.noEmails}</td></tr> : null}
                </tbody>
              </table>
            </div>
            {page?.has_more && page.next_cursor ? (
              <Button
                kind="ghost"
                disabled={loading}
                onClick={() => void loadData(page.next_cursor ?? undefined, true)}
              >
                {translations.loadMore}
              </Button>
            ) : null}
          </Tile>
        </Column>
      </Grid>
      <Panel className="gmail-dashboard__panel" forceClose={false} onClose={() => {
        if (selectionVersion.current === panelVersion) setSelectedEmail(null);
      }} translations={translations}>
        {detailContent}
      </Panel>
    </Section>
  );
}
