import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../lib/api";
import type {
  FeedbackCategory,
  FeedbackItem,
  FeedbackListResponse,
  FeedbackStatus,
  FeedbackSummaryResponse,
} from "../types";

const STATUS_TABS: { status: FeedbackStatus; label: string }[] = [
  { status: "NEW", label: "New" },
  { status: "READ", label: "Read" },
  { status: "ARCHIVED", label: "Archived" },
];

const CATEGORY_LABELS: Record<FeedbackCategory, string> = {
  IDEA: "Idea",
  PROBLEM: "Problem",
  OTHER: "Other",
};

function senderName(item: FeedbackItem) {
  const name = [item.user.firstName, item.user.lastName].filter(Boolean).join(" ");
  return name || item.user.username || item.user.email;
}

function formatDate(value: string) {
  return new Date(value).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function replyHref(item: FeedbackItem) {
  const subject = encodeURIComponent("Re: your Dishlist feedback");
  const quoted = item.message.split("\n").map((line) => `> ${line}`).join("\n");
  const body = encodeURIComponent(`\n\n${quoted}`);
  return `mailto:${item.user.email}?subject=${subject}&body=${body}`;
}

/** Feedback people send from the app's Settings, newest first. Admins only. */
export function FeedbackInbox() {
  const [status, setStatus] = useState<FeedbackStatus>("NEW");
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [counts, setCounts] = useState<FeedbackSummaryResponse["counts"] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<FeedbackItem | null>(null);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const loadCounts = useCallback(async () => {
    const summary = await apiFetch<FeedbackSummaryResponse>("/admin/feedback/summary");
    setCounts(summary.counts);
  }, []);

  const load = useCallback(async (cursor?: string) => {
    setError("");
    setIsLoading(true);
    try {
      const params = new URLSearchParams({ status });
      if (cursor) params.set("cursor", cursor);
      const [list] = await Promise.all([
        apiFetch<FeedbackListResponse>(`/admin/feedback?${params}`),
        loadCounts(),
      ]);
      setItems((current) => (cursor ? [...current, ...list.feedback] : list.feedback));
      setNextCursor(list.nextCursor);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load feedback");
    } finally {
      setIsLoading(false);
    }
  }, [loadCounts, status]);

  useEffect(() => {
    setSelected(null);
    void load();
  }, [load]);

  const setItemStatus = async (item: FeedbackItem, next: FeedbackStatus, keepInList = false) => {
    setIsSaving(true);
    setError("");
    try {
      const { feedback } = await apiFetch<{ feedback: FeedbackItem }>(`/admin/feedback/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: next }),
      });
      setSelected(feedback);
      // It leaves this tab's list once its status no longer matches, except
      // when opening marks it read: then it stays until the next refresh.
      setItems((current) =>
        next === status || keepInList
          ? current.map((entry) => (entry.id === feedback.id ? feedback : entry))
          : current.filter((entry) => entry.id !== feedback.id)
      );
      await loadCounts();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to update feedback");
    } finally {
      setIsSaving(false);
    }
  };

  const open = (item: FeedbackItem) => {
    setSelected(item);
    // Opening a new message marks it read, like an inbox.
    if (item.status === "NEW") void setItemStatus(item, "READ", true);
  };

  return (
    <div className="workspace">
      <aside className="queue" aria-label="Feedback inbox">
        <div className="queue-heading">
          <div>
            <p className="eyebrow">Feedback</p>
            <h2>{counts ? `${counts.NEW} new` : "—"}</h2>
          </div>
          <button className="icon-button" onClick={() => void load()} aria-label="Refresh feedback">
            ↻
          </button>
        </div>
        <div className="segmented" role="tablist" aria-label="Feedback status">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.status}
              role="tab"
              aria-selected={status === tab.status}
              className={status === tab.status ? "active" : ""}
              onClick={() => setStatus(tab.status)}
            >
              {tab.label}
              {counts ? ` · ${counts[tab.status]}` : ""}
            </button>
          ))}
        </div>
        {error && <p className="error queue-message" role="alert">{error}</p>}
        {!error && !isLoading && items.length === 0 && (
          <p className="queue-message">No {STATUS_TABS.find((tab) => tab.status === status)!.label.toLowerCase()} feedback.</p>
        )}
        <div className="report-list">
          {items.map((item) => (
            <button
              key={item.id}
              className={`report-row ${selected?.id === item.id ? "selected" : ""} ${item.status === "NEW" ? "unread" : ""}`}
              onClick={() => open(item)}
            >
              <span className="row-top">
                <strong>{senderName(item)}</strong>
                <span className={`status category-${item.category.toLowerCase()}`}>
                  {CATEGORY_LABELS[item.category]}
                </span>
              </span>
              <span className="feedback-preview">{item.message}</span>
              <span className="muted">{formatDate(item.createdAt)}</span>
            </button>
          ))}
        </div>
        {nextCursor && (
          <button className="load-more" disabled={isLoading} onClick={() => void load(nextCursor)}>
            {isLoading ? "Loading…" : "Load more"}
          </button>
        )}
      </aside>

      {selected ? (
        <main className="detail">
          <div className="detail-header">
            <div>
              <p className="eyebrow">{CATEGORY_LABELS[selected.category]} · {formatDate(selected.createdAt)}</p>
              <h1>{senderName(selected)}</h1>
            </div>
          </div>
          <section className="card">
            <p className="feedback-message">{selected.message}</p>
            <div className="actions">
              <a className="button-link primary-link" href={replyHref(selected)}>Reply by email</a>
              {selected.status === "ARCHIVED" ? (
                <button className="secondary" disabled={isSaving} onClick={() => void setItemStatus(selected, "READ")}>
                  Move to Read
                </button>
              ) : (
                <button className="secondary" disabled={isSaving} onClick={() => void setItemStatus(selected, "ARCHIVED")}>
                  Archive
                </button>
              )}
              {selected.status !== "NEW" && (
                <button className="secondary" disabled={isSaving} onClick={() => void setItemStatus(selected, "NEW")}>
                  Mark unread
                </button>
              )}
            </div>
          </section>
          <section className="card">
            <h2>From</h2>
            <div className="metadata-grid">
              <div><span>Email</span><strong className="mono">{selected.user.email}</strong></div>
              <div><span>Username</span><strong>{selected.user.username ? `@${selected.user.username}` : "—"}</strong></div>
              <div><span>App version</span><strong>{selected.appVersion ?? "—"}</strong></div>
              <div><span>Device</span><strong>{[selected.deviceModel, selected.platform && selected.osVersion ? `${selected.platform === "ios" ? "iOS" : selected.platform} ${selected.osVersion}` : null].filter(Boolean).join(" · ") || "—"}</strong></div>
            </div>
          </section>
        </main>
      ) : (
        <main className="detail empty-detail">
          <div>
            <p className="eyebrow">Inbox</p>
            <h1>Select feedback</h1>
            <p>Messages people send from Settings in the app.</p>
          </div>
        </main>
      )}
    </div>
  );
}
