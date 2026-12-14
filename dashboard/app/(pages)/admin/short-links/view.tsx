"use client";

import { Button, Column, Grid, InlineNotification, Section, TextInput, Tile } from "@carbon/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Auth } from "@/app/services/auth";
import "./page.scss";

type Link = {
  slug: string;
  url: string;
  shortUrl: string;
  active: boolean;
  source: "email" | "standalone";
  subject?: string;
};
type LinkPage = { items: Link[]; has_more: boolean; next_cursor: string | null };
type Detail = {
  link: Link;
  clicks: number;
  firstClick: string | null;
  lastClick: string | null;
  devices: Array<{ _id: string; count: number }>;
  referrers: Array<{ _id: string; count: number }>;
  referrersTruncated: boolean;
  days: Array<{ _id: string; count: number }>;
};

export default function ShortLinksView({ translations: t }: Readonly<{ translations: Record<string, string> }>) {
  const [items, setItems] = useState<Link[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [editUrl, setEditUrl] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const detailRequest = useRef(0);

  const request = useCallback(async (path: string, init?: RequestInit) => {
    if (!(await Auth.isAuth())) throw new Error(t.error);
    const headers = new Headers(init?.headers);
    headers.set("Authorization", Auth.bearer);
    const response = await fetch(path, { ...init, headers, cache: "no-store" });
    const body = await response.json();
    if (!response.ok) throw new Error(t[body.error] ?? t.error);
    return body;
  }, [t]);

  const load = useCallback(async (next?: string) => {
    setLoading(true);
    setError("");
    try {
      const query = next ? `?cursor=${encodeURIComponent(next)}` : "";
      const page: LinkPage = await request(`/api/short-links/admin${query}`);
      setItems((current) => next ? [...current, ...page.items] : page.items);
      setCursor(page.has_more ? page.next_cursor : null);
    } catch (error) {
      setError(error instanceof Error ? error.message : t.error);
    } finally {
      setLoading(false);
    }
  }, [request, t.error]);

  useEffect(() => {
    let active = true;
    request("/api/short-links/admin")
      .then((page: LinkPage) => {
        if (!active) return;
        setItems(page.items);
        setCursor(page.has_more ? page.next_cursor : null);
      })
      .catch((error: unknown) => {
        if (active) setError(error instanceof Error ? error.message : t.error);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [request, t.error]);

  const showDetail = async (slug: string) => {
    const id = ++detailRequest.current;
    setDetail(null);
    setDetailLoading(true);
    setError("");
    try {
      const value: Detail = await request(`/api/short-links/admin?slug=${encodeURIComponent(slug)}`);
      if (id !== detailRequest.current) return;
      setDetail(value);
      setEditUrl(value.link.url);
    } catch (error) {
      if (id === detailRequest.current) setError(error instanceof Error ? error.message : t.error);
    } finally {
      if (id === detailRequest.current) setDetailLoading(false);
    }
  };

  const create = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await request("/api/short-links/admin", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url }),
      });
      setUrl("");
      setNotice(t.saved);
      await load();
    } catch (error) {
      setError(error instanceof Error ? error.message : t.error);
    } finally {
      setSaving(false);
    }
  };

  const update = async (change: { url?: string; active?: boolean }) => {
    if (!detail) return;
    const slug = detail.link.slug;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await request("/api/short-links/admin", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug, ...change }),
      });
      setNotice(t.saved);
      await load();
      await showDetail(slug);
    } catch (error) {
      setError(error instanceof Error ? error.message : t.error);
    } finally {
      setSaving(false);
    }
  };

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setError("");
      setNotice(t.copied);
    } catch {
      setError(t.error);
    }
  };
  const date = (value: string | null) => value ? new Date(value).toLocaleString() : "—";

  return (
    <Section className="short-links">
      <Grid>
        <Column sm={4} md={8} lg={16}>
          <div className="short-links__heading">
            <div><h1>{t.title}</h1><p>{t.subtitle}</p></div>
            <Button kind="secondary" disabled={loading} onClick={() => {
              void load();
              if (detail) void showDetail(detail.link.slug);
            }}>{t.refresh}</Button>
          </div>
          {error ? <InlineNotification kind="error" lowContrast title={error} hideCloseButton /> : null}
          {notice ? <InlineNotification kind="success" lowContrast title={notice} hideCloseButton /> : null}
          <Tile className="short-links__tile">
            <TextInput id="short-link-url" labelText={t.url} value={url} onChange={(event) => setUrl(event.target.value)} />
            <Button disabled={saving || !url.trim()} onClick={() => void create()}>{t.create}</Button>
          </Tile>
          <Tile className="short-links__tile">
            {loading ? <p>{t.loading}</p> : null}
            <div className="short-links__table">
              <table className="cds--data-table cds--data-table--compact">
                <thead><tr><th>{t.shortUrl}</th><th>{t.destination}</th><th>{t.source}</th><th>{t.status}</th><th>{t.details}</th></tr></thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.slug}>
                      <td><a href={item.shortUrl} target="_blank" rel="noreferrer">{item.shortUrl}</a></td>
                      <td>{item.url}</td>
                      <td>{t[item.source]}</td>
                      <td>{item.active ? t.active : t.inactive}</td>
                      <td><Button kind="ghost" size="sm" onClick={() => void showDetail(item.slug)}>{t.details}</Button></td>
                    </tr>
                  ))}
                  {!loading && !items.length ? <tr><td colSpan={5}>{t.empty}</td></tr> : null}
                </tbody>
              </table>
            </div>
            {cursor ? <Button kind="ghost" disabled={loading} onClick={() => void load(cursor)}>{t.loadMore}</Button> : null}
          </Tile>
          {detailLoading ? <p>{t.loading}</p> : null}
          {detail ? (
            <Tile className="short-links__tile">
              <h2>{t.details}: {detail.link.shortUrl}</h2>
              {detail.link.subject ? <p>{detail.link.subject}</p> : null}
              <Button kind="secondary" onClick={() => void copy(detail.link.shortUrl)}>{t.copy}</Button>
              <TextInput id="short-link-edit" labelText={t.destination} value={editUrl} onChange={(event) => setEditUrl(event.target.value)} />
              <div className="short-links__actions">
                <Button disabled={saving || !editUrl.trim() || editUrl === detail.link.url} onClick={() => void update({ url: editUrl })}>{t.save}</Button>
                <Button kind="secondary" disabled={saving} onClick={() => void update({ active: !detail.link.active })}>
                  {detail.link.active ? t.disable : t.enable}
                </Button>
              </div>
              <p>{t.note}</p>
              <p>{t.clicks}: <strong>{detail.clicks}</strong></p>
              <p>{t.firstClick}: {date(detail.firstClick)}</p>
              <p>{t.lastClick}: {date(detail.lastClick)}</p>
              <h3>{t.devices}</h3>
              {detail.devices.length ? detail.devices.map((item) => <p key={item._id}>{t[item._id] ?? item._id}: {item.count}</p>) : <p>{t.none}</p>}
              <h3>{t.referrers}</h3>
              {detail.referrers.length ? detail.referrers.map((item) => <p key={item._id}>{t[item._id] ?? item._id}: {item.count}</p>) : <p>{t.none}</p>}
              {detail.referrersTruncated ? <p>{t.referrersTruncated}</p> : null}
              <h3>{t.days}</h3>
              {detail.days.length ? detail.days.map((item) => <p key={item._id}>{item._id}: {item.count}</p>) : <p>{t.none}</p>}
            </Tile>
          ) : null}
        </Column>
      </Grid>
    </Section>
  );
}
