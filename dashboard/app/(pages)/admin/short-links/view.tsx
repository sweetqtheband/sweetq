"use client";

import {
  Button,
  IconButton,
  Section,
  TableContainer,
  TableToolbar,
  TableToolbarContent,
  TextInput,
} from "@carbon/react";
import { Add, Renew, VisualInspection } from "@carbon/react/icons";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { Panel } from "@/app/components";
import { Auth } from "@/app/services/auth";
import { useToast } from "@/app/hooks/toast";
import "./page.scss";
import Loader from "../loading";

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

function LinkCreate({
  request,
  t,
  onCreated,
}: Readonly<{
  request: Request;
  t: Record<string, string>;
  onCreated: () => void;
}>) {
  const { addToast } = useToast();
  const [url, setUrl] = useState("");
  const [slug, setSlug] = useState("");
  const [saving, setSaving] = useState(false);

  const create = async () => {
    setSaving(true);
    try {
      await request("/api/short-links/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, ...(slug.trim() ? { slug: slug.trim() } : {}) }),
      });
      onCreated();
    } catch (error) {
      addToast({ kind: "error", lowContrast: true, role: "alert", title: error instanceof Error ? error.message : t.error });
    } finally {
      setSaving(false);
    }
  };

  return (<>
    <form
      id="short-link-create"
      className="fields short-links__details"
      onSubmit={(event) => {
        event.preventDefault();
        void create();
      }}
    >
      <h3>{t.add}</h3>
      <TextInput
        id="short-link-url"
        labelText={t.url}
        value={url}
        onChange={(event) => setUrl(event.target.value)}
      />
      <TextInput
        id="short-link-slug"
        labelText={t.slugOptional}
        helperText={t.slugHelp}
        value={slug}
        onChange={(event) => setSlug(event.target.value)}
      />
    </form>
    <footer className="short-links__footer">
      <Button size="md" type="submit" form="short-link-create" disabled={saving || !url.trim()}>
        {t.create}
      </Button>
    </footer>
  </>);
}

const LinkDetails = forwardRef<
  DetailHandle,
  {
    initialSlug: string;
    request: Request;
    t: Record<string, string>;
    onUpdated: (version: number, slug?: string) => void;
    onDeleted: (version: number) => void;
    version: number;
  }
>(function LinkDetails({ initialSlug, request, t, onUpdated, onDeleted, version }, ref) {
  const { addToast } = useToast();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [editUrl, setEditUrl] = useState("");
  const [editSlug, setEditSlug] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const requestId = useRef(0);
  const currentSlug = useRef(initialSlug);

  const load = useCallback(
    async (slug: string, preserveDraft = false) => {
      const id = ++requestId.current;
      setLoading(true);
      try {
        const value = await request<Detail>(
          `/api/short-links/admin?slug=${encodeURIComponent(slug)}`
        );
        if (id !== requestId.current) return;
        currentSlug.current = value.link.slug;
        setDetail(value);
        if (!preserveDraft) {
          setEditUrl(value.link.url);
          setEditSlug(value.link.slug);
        }
      } catch (error) {
        if (id === requestId.current) addToast({ kind: "error", lowContrast: true, role: "alert",
          title: error instanceof Error ? error.message : t.error });
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    },
    [addToast, request, t.error]
  );

  useImperativeHandle(ref, () => ({ refresh: () => void load(currentSlug.current) }), [load]);
  useEffect(() => {
    const sequence = requestId;
    const id = ++sequence.current;
    request<Detail>(`/api/short-links/admin?slug=${encodeURIComponent(currentSlug.current)}`)
      .then((value) => {
        if (sequence.current !== id) return;
        currentSlug.current = value.link.slug;
        setDetail(value);
        setEditUrl(value.link.url);
        setEditSlug(value.link.slug);
      })
      .catch((error: unknown) => {
        if (sequence.current === id) addToast({ kind: "error", lowContrast: true, role: "alert",
          title: error instanceof Error ? error.message : t.error });
      })
      .finally(() => {
        if (sequence.current === id) setLoading(false);
      });
    return () => {
      sequence.current++;
    };
  }, [addToast, request, t.error]);

  const update = async (change: { active: boolean }) => {
    if (!detail) return;
    setSaving(true);
    try {
      await request("/api/short-links/admin", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: currentSlug.current, ...change }),
      });
      addToast({ kind: "success", lowContrast: true, role: "status", title: t.saved });
      onUpdated(version);
      await load(currentSlug.current, true);
    } catch (error) {
      addToast({ kind: "error", lowContrast: true, role: "alert", title: error instanceof Error ? error.message : t.error });
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    if (!detail) return;
    const newSlug = editSlug.trim();
    const url = editUrl.trim();
    const rename = newSlug !== detail.link.slug;
    const changeUrl = url !== detail.link.url;
    if (!newSlug || !url || (!rename && !changeUrl)) return;
    setSaving(true);
    let renamed = false;
    let slug = currentSlug.current;
    try {
      if (rename) {
        await request("/api/short-links/admin", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ slug, newSlug }),
        });
        renamed = true;
        slug = newSlug;
        currentSlug.current = slug;
        setEditSlug(slug);
        setDetail((current) => current && {
          ...current,
          link: { ...current.link, slug, shortUrl: `${new URL(current.link.shortUrl).origin}/s/${slug}` },
        });
      }
      if (changeUrl) {
        await request("/api/short-links/admin", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ slug, url }),
        });
      }
      addToast({ kind: "success", lowContrast: true, role: "status", title: t.saved });
      onUpdated(version, renamed ? slug : undefined);
      await load(slug);
    } catch (error) {
      if (renamed) onUpdated(version, slug);
      const message = error instanceof Error ? error.message : t.error;
      addToast({ kind: "error", lowContrast: true, role: "alert",
        title: renamed && changeUrl ? `${t.partialSave} ${message}` : message });
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!detail) return;
    setSaving(true);
    try {
      await request("/api/short-links/admin", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug: currentSlug.current }),
      });
      onDeleted(version);
    } catch (error) {
      addToast({ kind: "error", lowContrast: true, role: "alert", title: error instanceof Error ? error.message : t.error });
      setSaving(false);
    }
  };
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      addToast({ kind: "success", lowContrast: true, role: "status", title: t.copied });
    } catch {
      addToast({ kind: "error", lowContrast: true, role: "alert", title: t.error });
    }
  };
  const date = (value: string | null) => (value ? new Date(value).toLocaleString() : "—");

  return (<>
    <div id={`short-link-detail-${initialSlug}`} className="fields short-links__details">
      {loading ? <Loader /> : null}
      {detail ? (
        <>
          <div className="short-links__copy-row">
            <TextInput id="short-link-current-url" labelText={t.shortUrl} value={detail.link.shortUrl} readOnly />
            <Button kind="secondary" onClick={() => void copy(detail.link.shortUrl)}>
              {t.copy}
            </Button>
          </div>
          {detail.link.subject ? <p>{detail.link.subject}</p> : null}
          <TextInput
            id="short-link-edit-slug"
            labelText={t.slug}
            helperText={t.slugWarning}
            value={editSlug}
            onChange={(event) => setEditSlug(event.target.value)}
          />
          <TextInput
            id="short-link-edit"
            labelText={t.destination}
            value={editUrl}
            onChange={(event) => setEditUrl(event.target.value)}
          />
          {confirmDelete ? <p>{t.deleteWarning}</p> : null}
          <p>{t.note}</p>
          <div className="short-links__statistics">
            <section className="short-links__stat">
              <h5>{t.clicks}</h5>
              <strong className="short-links__count">{detail.clicks}</strong>
              <p>{t.firstClick}: {date(detail.firstClick)}</p>
              <p>{t.lastClick}: {date(detail.lastClick)}</p>
            </section>
            <section className="short-links__stat">
              <h5>{t.devices}</h5>
              {detail.devices.length ? detail.devices.map((item) => (
                <p key={item._id}>{t[item._id] ?? item._id}: {item.count}</p>
              )) : <p>{t.none}</p>}
            </section>
            <section className="short-links__stat">
              <h5>{t.referrers}</h5>
              {detail.referrers.length ? detail.referrers.map((item) => (
                <p key={item._id}>{t[item._id] ?? item._id}: {item.count}</p>
              )) : <p>{t.none}</p>}
              {detail.referrersTruncated ? <p>{t.referrersTruncated}</p> : null}
            </section>
            <section className="short-links__stat">
              <h5>{t.days}</h5>
              {detail.days.length ? detail.days.map((item) => (
                <p key={item._id}>{item._id}: {item.count}</p>
              )) : <p>{t.none}</p>}
            </section>
          </div>
        </>
      ) : null}
    </div>
    {detail && <footer className="short-links__footer">
      <div className="short-links__footer-actions">
        {confirmDelete ? <>
          <Button size="md" kind="danger" disabled={saving} onClick={() => void remove()}>{t.deleteConfirm}</Button>
          <Button size="md" kind="secondary" disabled={saving} onClick={() => setConfirmDelete(false)}>{t.cancel}</Button>
        </> : <>
          <Button size="md" kind="secondary" disabled={saving} onClick={() => void update({ active: !detail.link.active })}>
            {detail.link.active ? t.disable : t.enable}
          </Button>
          <Button size="md" kind="danger" disabled={saving} onClick={() => setConfirmDelete(true)}>{t.delete}</Button>
        </>}
      </div>
      {!confirmDelete && <Button size="md" disabled={saving || !editSlug.trim() || !editUrl.trim() ||
        (editSlug.trim() === detail.link.slug && editUrl.trim() === detail.link.url)}
        onClick={() => void save()}>{t.save}</Button>}
    </footer>}
  </>);
});

export default function ShortLinksView({
  translations: t,
}: Readonly<{ translations: Record<string, string> }>) {
  const { addToast } = useToast();
  const [items, setItems] = useState<Link[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [selection, setSelection] = useState<
    { kind: "create"; version: number } | { kind: "detail"; slug: string; version: number } | null
  >(null);
  const selectionVersion = useRef(0);
  const detailRef = useRef<DetailHandle>(null);
  const [loading, setLoading] = useState(true);
  const request = useCallback(
    async <T,>(path: string, init?: RequestInit): Promise<T> => {
      if (!(await Auth.isAuth())) throw new Error(t.error);
      const headers = new Headers(init?.headers);
      headers.set("Authorization", Auth.bearer);
      const response = await fetch(path, { ...init, headers, cache: "no-store" });
      const body: T & { error?: string } = await response.json();
      if (!response.ok) throw new Error((body.error && t[body.error]) || t.error);
      return body;
    },
    [t]
  );

  const load = useCallback(
    async (next?: string) => {
      setLoading(true);
      try {
        const query = next ? `?cursor=${encodeURIComponent(next)}` : "";
        const page = await request<LinkPage>(`/api/short-links/admin${query}`);
        setItems((current) => (next ? [...current, ...page.items] : page.items));
        setCursor(page.has_more ? page.next_cursor : null);
      } catch (error) {
        addToast({ kind: "error", lowContrast: true, role: "alert", title: error instanceof Error ? error.message : t.error });
      } finally {
        setLoading(false);
      }
    },
    [addToast, request, t.error]
  );

  useEffect(() => {
    let active = true;
    request<LinkPage>("/api/short-links/admin")
      .then((page) => {
        if (!active) return;
        setItems(page.items);
        setCursor(page.has_more ? page.next_cursor : null);
      })
      .catch((error: unknown) => {
        if (active) addToast({ kind: "error", lowContrast: true, role: "alert",
          title: error instanceof Error ? error.message : t.error });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [addToast, request, t.error]);

  const onUpdated = useCallback(
    (version: number, slug?: string) => {
      if (slug) {
        setSelection((current) =>
          current?.kind === "detail" && current.version === version ? { ...current, slug } : current
        );
      }
      void load();
    },
    [load]
  );
  const onDeleted = useCallback(
    (version: number) => {
      setSelection((current) => (current?.version === version ? null : current));
      addToast({ kind: "success", lowContrast: true, role: "status", title: t.deleted });
      void load();
    },
    [addToast, load, t.deleted]
  );
  const onCreated = useCallback(
    (version: number) => {
      setSelection((current) => (current?.version === version ? null : current));
      addToast({ kind: "success", lowContrast: true, role: "status", title: t.saved });
      void load();
    },
    [addToast, load, t.saved]
  );
  const detailContent = useMemo(() => {
    if (!selection) return null;
    return selection.kind === "create" ? (
      <LinkCreate
        key={selection.version}
        request={request}
        t={t}
        onCreated={() => onCreated(selection.version)}
      />
    ) : (
      <LinkDetails
        key={selection.version}
        ref={detailRef}
        version={selection.version}
        initialSlug={selection.slug}
        request={request}
        t={t}
        onUpdated={onUpdated}
        onDeleted={onDeleted}
      />
    );
  }, [selection, request, t, onUpdated, onDeleted, onCreated]);

  return (
    <Section className="short-links">
      <TableContainer>
        <TableToolbar>
          <TableToolbarContent>
            <Button
              kind="secondary"
              renderIcon={Renew}
              disabled={loading}
              onClick={() => {
                void load();
                detailRef.current?.refresh();
              }}
            >
              {t.refresh}
            </Button>
            <Button
              renderIcon={Add}
              onClick={() => {
                setSelection({ kind: "create", version: ++selectionVersion.current });
              }}
            >
              {t.add}
            </Button>
          </TableToolbarContent>
        </TableToolbar>
        {loading ? <Loader /> : null}
        <div className="short-links__table">
          <table className="cds--data-table cds--data-table--compact">
            <thead>
              <tr>
                <th>{t.shortUrl}</th>
                <th>{t.source}</th>
                <th>{t.status}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const expanded = selection?.kind === "detail" && selection.slug === item.slug;
                const toggleDetails = () => setSelection(
                  expanded
                    ? null
                    : { kind: "detail", slug: item.slug, version: ++selectionVersion.current }
                );
                return (
                  <tr
                    key={item.slug}
                    className="short-links__row"
                    tabIndex={0}
                    aria-expanded={expanded}
                    aria-controls={expanded ? `short-link-detail-${item.slug}` : undefined}
                    onClick={toggleDetails}
                    onKeyDown={(event) => {
                      if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                        event.preventDefault();
                        toggleDetails();
                      }
                    }}
                  >
                    <td>
                      <IconButton
                        kind="ghost"
                        label={t.viewFile}
                        size="sm"
                        href={item.shortUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="short-links__link"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <VisualInspection />
                      </IconButton>
                      {item.shortUrl}
                    </td>
                    <td>{t[item.source]}</td>
                    <td>{item.active ? t.active : t.inactive}</td>
                  </tr>
                );
              })}
              {!loading && !items.length ? (
                <tr>
                  <td colSpan={3}>{t.empty}</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        {cursor ? (
          <Button kind="ghost" disabled={loading} onClick={() => void load(cursor)}>
            {t.loadMore}
          </Button>
        ) : null}
      </TableContainer>
      <Panel
        className="short-links__panel"
        forceClose={false}
        translations={t}
        onClose={() => {
          setSelection((current) => (current?.version === selection?.version ? null : current));
        }}
      >
        {detailContent}
      </Panel>
    </Section>
  );
}
