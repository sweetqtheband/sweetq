"use client";

import { Button, Column, Grid, InlineNotification, Section, TextInput, Tile } from "@carbon/react";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Panel } from "@/app/components";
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
type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
type DetailHandle = { refresh: () => void };

const LinkDetails = forwardRef<DetailHandle, {
  initialSlug: string;
  request: Request;
  t: Record<string, string>;
  onUpdated: () => void;
  onDeleted: (version: number) => void;
  version: number;
}>(function LinkDetails({ initialSlug, request, t, onUpdated, onDeleted, version }, ref) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [editUrl, setEditUrl] = useState("");
  const [editSlug, setEditSlug] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const requestId = useRef(0);
  const currentSlug = useRef(initialSlug);

  const load = useCallback(async (slug: string) => {
    const id = ++requestId.current;
    setLoading(true);
    setError("");
    try {
      const value = await request<Detail>(`/api/short-links/admin?slug=${encodeURIComponent(slug)}`);
      if (id !== requestId.current) return;
      currentSlug.current = value.link.slug;
      setDetail(value);
      setEditUrl(value.link.url);
      setEditSlug(value.link.slug);
    } catch (error) {
      if (id === requestId.current) setError(error instanceof Error ? error.message : t.error);
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [request, t.error]);

  useImperativeHandle(ref, () => ({ refresh: () => void load(currentSlug.current) }), [load]);
  useEffect(() => {
    const sequence = requestId;
    const id = ++sequence.current;
    request<Detail>(`/api/short-links/admin?slug=${encodeURIComponent(initialSlug)}`)
      .then((value) => {
        if (sequence.current !== id) return;
        currentSlug.current = value.link.slug;
        setDetail(value);
        setEditUrl(value.link.url);
        setEditSlug(value.link.slug);
      })
      .catch((error: unknown) => {
        if (sequence.current === id) setError(error instanceof Error ? error.message : t.error);
      })
      .finally(() => {
        if (sequence.current === id) setLoading(false);
      });
    return () => { sequence.current++; };
  }, [initialSlug, request, t.error]);

  const update = async (change: { url?: string; active?: boolean; newSlug?: string }) => {
    if (!detail) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await request("/api/short-links/admin", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: detail.link.slug, ...change }),
      });
      setNotice(t.saved);
      onUpdated();
      await load(change.newSlug ?? detail.link.slug);
    } catch (error) {
      setError(error instanceof Error ? error.message : t.error);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!detail) return;
    setSaving(true);
    setError("");
    try {
      await request("/api/short-links/admin", {
        method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: detail.link.slug }),
      });
      onDeleted(version);
    } catch (error) {
      setError(error instanceof Error ? error.message : t.error);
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
    <div className="fields short-links__details">
      {error ? <InlineNotification kind="error" lowContrast title={error} hideCloseButton /> : null}
      {notice ? <InlineNotification kind="success" lowContrast title={notice} hideCloseButton /> : null}
      {loading ? <p>{t.loading}</p> : null}
      {detail ? (
        <>
          <h2>{t.details}: {detail.link.shortUrl}</h2>
          {detail.link.subject ? <p>{detail.link.subject}</p> : null}
          <Button kind="secondary" onClick={() => void copy(detail.link.shortUrl)}>{t.copy}</Button>
          <TextInput id="short-link-edit-slug" labelText={t.slug} helperText={t.slugWarning} value={editSlug} onChange={(event) => setEditSlug(event.target.value)} />
          <Button disabled={saving || !editSlug.trim() || editSlug === detail.link.slug} onClick={() => void update({ newSlug: editSlug.trim() })}>{t.saveSlug}</Button>
          <TextInput id="short-link-edit" labelText={t.destination} value={editUrl} onChange={(event) => setEditUrl(event.target.value)} />
          <div className="short-links__actions">
            <Button disabled={saving || !editUrl.trim() || editUrl === detail.link.url} onClick={() => void update({ url: editUrl })}>{t.save}</Button>
            <Button kind="secondary" disabled={saving} onClick={() => void update({ active: !detail.link.active })}>
              {detail.link.active ? t.disable : t.enable}
            </Button>
          </div>
          {confirmDelete ? (
            <div>
              <p>{t.deleteWarning}</p>
              <div className="short-links__actions">
                <Button kind="danger" disabled={saving} onClick={() => void remove()}>{t.deleteConfirm}</Button>
                <Button kind="secondary" disabled={saving} onClick={() => setConfirmDelete(false)}>{t.cancel}</Button>
              </div>
            </div>
          ) : <Button kind="danger" disabled={saving} onClick={() => setConfirmDelete(true)}>{t.delete}</Button>}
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
        </>
      ) : null}
    </div>
  );
});

export default function ShortLinksView({ translations: t }: Readonly<{ translations: Record<string, string> }>) {
  const [items, setItems] = useState<Link[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [slug, setSlug] = useState("");
  const [selection, setSelection] = useState<{ slug: string; version: number } | null>(null);
  const selectionVersion = useRef(0);
  const detailRef = useRef<DetailHandle>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const request = useCallback(async <T,>(path: string, init?: RequestInit): Promise<T> => {
    if (!(await Auth.isAuth())) throw new Error(t.error);
    const headers = new Headers(init?.headers);
    headers.set("Authorization", Auth.bearer);
    const response = await fetch(path, { ...init, headers, cache: "no-store" });
    const body: T & { error?: string } = await response.json();
    if (!response.ok) throw new Error((body.error && t[body.error]) || t.error);
    return body;
  }, [t]);

  const load = useCallback(async (next?: string) => {
    setLoading(true);
    setError("");
    try {
      const query = next ? `?cursor=${encodeURIComponent(next)}` : "";
      const page = await request<LinkPage>(`/api/short-links/admin${query}`);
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
    request<LinkPage>("/api/short-links/admin")
      .then((page) => {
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

  const create = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await request("/api/short-links/admin", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url, ...(slug.trim() ? { slug: slug.trim() } : {}) }),
      });
      setUrl("");
      setSlug("");
      setNotice(t.saved);
      await load();
    } catch (error) {
      setError(error instanceof Error ? error.message : t.error);
    } finally {
      setSaving(false);
    }
  };

  const onUpdated = useCallback(() => { void load(); }, [load]);
  const onDeleted = useCallback((version: number) => {
    setSelection((current) => current?.version === version ? null : current);
    setNotice(t.deleted);
    void load();
  }, [load, t.deleted]);
  const detailContent = useMemo(() => selection ? (
    <LinkDetails key={selection.version} ref={detailRef} version={selection.version} initialSlug={selection.slug} request={request} t={t} onUpdated={onUpdated} onDeleted={onDeleted} />
  ) : null, [selection, request, t, onUpdated, onDeleted]);

  return (
    <Section className="short-links">
      <Grid>
        <Column sm={4} md={8} lg={16}>
          <div className="short-links__heading">
            <div><h1>{t.title}</h1><p>{t.subtitle}</p></div>
            <Button kind="secondary" disabled={loading} onClick={() => {
              void load();
              detailRef.current?.refresh();
            }}>{t.refresh}</Button>
          </div>
          {error ? <InlineNotification kind="error" lowContrast title={error} hideCloseButton /> : null}
          {notice ? <InlineNotification kind="success" lowContrast title={notice} hideCloseButton /> : null}
          <Tile className="short-links__tile">
            <TextInput id="short-link-url" labelText={t.url} value={url} onChange={(event) => setUrl(event.target.value)} />
            <TextInput id="short-link-slug" labelText={t.slugOptional} helperText={t.slugHelp} value={slug} onChange={(event) => setSlug(event.target.value)} />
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
                      <td><Button kind="ghost" size="sm" onClick={() => setSelection({ slug: item.slug, version: ++selectionVersion.current })}>{t.details}</Button></td>
                    </tr>
                  ))}
                  {!loading && !items.length ? <tr><td colSpan={5}>{t.empty}</td></tr> : null}
                </tbody>
              </table>
            </div>
            {cursor ? <Button kind="ghost" disabled={loading} onClick={() => void load(cursor)}>{t.loadMore}</Button> : null}
          </Tile>
        </Column>
      </Grid>
      <Panel className="short-links__panel" forceClose={false} translations={t} onClose={() => {
        setSelection((current) => current?.version === selection?.version ? null : current);
      }}>
        {detailContent}
      </Panel>
    </Section>
  );
}
