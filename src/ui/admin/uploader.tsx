"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { HEIC_HELP, heicToJpeg, isHeic } from "./heic";

/**
 * Direct-to-storage uploader (MEDIA.md § Upload flow): multipart parts with progress, bounded
 * concurrency, per-part retry with backoff, pause/cancel, and resume of interrupted batches.
 */

const FILE_CONCURRENCY = 3;
const PART_CONCURRENCY = 2;
const MAX_PART_ATTEMPTS = 5;
const SIGN_CHUNK = 20;

type Ticket = {
  uploadId: string;
  fingerprint: string;
  partSize: number;
  partCount: number;
  status: "initiated" | "completed" | "rejected";
  error?: string;
};
type FileState = {
  file: File;
  fingerprint: string;
  ticket?: Ticket;
  loaded: number;
  status: "waiting" | "uploading" | "done" | "failed" | "rejected" | "canceled";
  error?: string;
};

const fp = (f: File) => `${f.name}:${f.size}:${f.lastModified}`;
const storeKey = (galleryId: string) => `gk-upload:${galleryId}`;

type Saved = { batchId: string; remaining: number; total: number };
function readSaved(galleryId: string): Saved | null {
  try {
    return JSON.parse(localStorage.getItem(storeKey(galleryId)) ?? "null") as Saved | null;
  } catch {
    return null;
  }
}
function writeSaved(galleryId: string, value: Saved | null) {
  try {
    if (value) localStorage.setItem(storeKey(galleryId), JSON.stringify(value));
    else localStorage.removeItem(storeKey(galleryId));
  } catch {
    /* storage unavailable: resume just won't be offered */
  }
  window.dispatchEvent(new Event("gk-upload-saved"));
}

/** The interrupted batch remembered in this browser (null during SSR). */
function useSavedRaw(galleryId: string): string | null {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener("storage", cb);
      window.addEventListener("gk-upload-saved", cb);
      return () => {
        window.removeEventListener("storage", cb);
        window.removeEventListener("gk-upload-saved", cb);
      };
    },
    () => {
      try {
        return localStorage.getItem(storeKey(galleryId));
      } catch {
        return null;
      }
    },
    () => null,
  );
}

async function api<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(
    url,
    body === undefined
      ? { cache: "no-store" }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);
  return json;
}

function putPart(
  url: string,
  blob: Blob,
  onProgress: (loaded: number) => void,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(
            Object.assign(new Error(`Storage returned ${xhr.status}`), { status: xhr.status }),
          );
    xhr.onerror = () => reject(new Error("Network error"));
    xhr.onabort = () => reject(new DOMException("Aborted", "AbortError"));
    signal.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(blob);
  });
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const id = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(id);
        reject(new DOMException("Aborted", "AbortError"));
      },
      { once: true },
    );
  });

function formatDuration(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  if (seconds < 60) return "less than a minute left";
  const m = Math.round(seconds / 60);
  return m < 60 ? `about ${m} min left` : `about ${Math.round(m / 60)} h left`;
}

export function useUploader({
  galleryId,
  onFileDone,
  onBatchDone,
}: {
  galleryId: string;
  onFileDone: () => void;
  onBatchDone: () => void;
}) {
  const [files, setFiles] = useState<FileState[]>([]);
  const [paused, setPaused] = useState(false);
  const [converting, setConverting] = useState(0);
  const [hideInterrupted, setHideInterrupted] = useState(false);
  const savedRaw = useSavedRaw(galleryId);
  const interrupted = useMemo<Saved | null>(() => {
    if (hideInterrupted || !savedRaw) return null;
    try {
      return JSON.parse(savedRaw) as Saved;
    } catch {
      return null;
    }
  }, [savedRaw, hideInterrupted]);
  const [eta, setEta] = useState("");
  const filesRef = useRef<FileState[]>([]);
  const batchRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController>(new AbortController());
  const pausedRef = useRef(false);
  const runningRef = useRef(0);
  const startedAt = useRef<{ t: number; bytes: number } | null>(null);

  const update = useCallback((fingerprint: string, patch: Partial<FileState>) => {
    filesRef.current = filesRef.current.map((f) =>
      f.fingerprint === fingerprint ? { ...f, ...patch } : f,
    );
    setFiles(filesRef.current);
  }, []);

  const persist = useCallback(() => {
    const all = filesRef.current;
    const remaining = all.filter(
      (f) => f.status === "waiting" || f.status === "uploading" || f.status === "failed",
    ).length;
    if (batchRef.current && remaining > 0)
      writeSaved(galleryId, { batchId: batchRef.current, remaining, total: all.length });
    else writeSaved(galleryId, null);
  }, [galleryId]);

  const uploadFile = useCallback(
    async (state: FileState) => {
      const signal = abortRef.current.signal;
      const t = state.ticket!;
      update(state.fingerprint, { status: "uploading", error: undefined });
      try {
        const { parts: have } = await api<{ parts: number[] }>(`/api/uploads/${t.uploadId}/parts`);
        const done = new Set(have);
        const partLoaded = new Map<number, number>();
        for (const n of done)
          partLoaded.set(n, Math.min(t.partSize, state.file.size - (n - 1) * t.partSize));
        const report = () =>
          update(state.fingerprint, {
            loaded: [...partLoaded.values()].reduce((a, b) => a + b, 0),
          });
        report();
        const todo = Array.from({ length: t.partCount }, (_, i) => i + 1).filter(
          (n) => !done.has(n),
        );
        const urls = new Map<number, string>();
        const sign = async (numbers: number[]) => {
          const { urls: signed } = await api<{ urls: { partNumber: number; url: string }[] }>(
            `/api/uploads/${t.uploadId}/sign`,
            { parts: numbers },
          );
          for (const u of signed) urls.set(u.partNumber, u.url);
        };
        const queue = [...todo];
        const worker = async () => {
          while (queue.length) {
            while (pausedRef.current) await sleep(400, signal);
            const n = queue.shift()!;
            if (!urls.has(n))
              await sign(
                queue
                  .slice(0, SIGN_CHUNK - 1)
                  .concat(n)
                  .filter((x) => !urls.has(x)),
              );
            const blob = state.file.slice(
              (n - 1) * t.partSize,
              Math.min(n * t.partSize, state.file.size),
            );
            for (let attempt = 1; ; attempt++) {
              try {
                await putPart(
                  urls.get(n)!,
                  blob,
                  (loaded) => {
                    partLoaded.set(n, loaded);
                    report();
                  },
                  signal,
                );
                partLoaded.set(n, blob.size);
                report();
                break;
              } catch (err) {
                if ((err as DOMException).name === "AbortError" || attempt >= MAX_PART_ATTEMPTS)
                  throw err;
                partLoaded.set(n, 0);
                if ((err as { status?: number }).status === 403) await sign([n]); // URL expired
                await sleep(
                  Math.min(30_000, 1000 * 2 ** attempt) * (0.75 + Math.random() / 2),
                  signal,
                );
                while (!navigator.onLine) await sleep(1000, signal);
              }
            }
          }
        };
        await Promise.all(Array.from({ length: Math.min(PART_CONCURRENCY, todo.length) }, worker));
        await api(`/api/uploads/${t.uploadId}/complete`, {});
        update(state.fingerprint, { status: "done", loaded: state.file.size });
        onFileDone();
      } catch (err) {
        if ((err as DOMException).name === "AbortError") return;
        update(state.fingerprint, {
          status: "failed",
          error: err instanceof Error ? err.message : "Upload failed",
        });
      } finally {
        persist();
      }
    },
    [onFileDone, persist, update],
  );

  const pumpRef = useRef<() => void>(() => {});
  const pump = useCallback(() => {
    while (runningRef.current < FILE_CONCURRENCY) {
      const next = filesRef.current.find((f) => f.status === "waiting" && f.ticket);
      if (!next) break;
      runningRef.current++;
      update(next.fingerprint, { status: "uploading" });
      void uploadFile(next).finally(() => {
        runningRef.current--;
        if (filesRef.current.every((f) => f.status !== "waiting" && f.status !== "uploading"))
          onBatchDone();
        pumpRef.current();
      });
    }
  }, [onBatchDone, update, uploadFile]);
  useEffect(() => {
    pumpRef.current = pump;
  }, [pump]);

  const add = useCallback(
    async (input: File[]) => {
      if (!input.length) return;
      // Convert iPhone HEIC photos in the browser first (see heic.ts); unreadable ones are
      // listed as rejected with instructions.
      const list: File[] = [];
      const heic = input.filter(isHeic);
      if (heic.length) setConverting(heic.length);
      for (const file of input) {
        if (!isHeic(file)) {
          list.push(file);
          continue;
        }
        const jpeg = await heicToJpeg(file);
        setConverting((n) => Math.max(0, n - 1));
        if (jpeg) list.push(jpeg);
        else {
          filesRef.current = [
            ...filesRef.current.filter((f) => f.fingerprint !== fp(file)),
            { file, fingerprint: fp(file), loaded: 0, status: "rejected", error: HEIC_HELP },
          ];
          setFiles(filesRef.current);
        }
      }
      if (!list.length) return;
      if (abortRef.current.signal.aborted) abortRef.current = new AbortController();
      const known = new Set(filesRef.current.map((f) => f.fingerprint));
      const fresh = list.filter((f) => !known.has(fp(f)));
      const resumeBatch = batchRef.current ?? readSaved(galleryId)?.batchId ?? undefined;
      filesRef.current = [
        ...filesRef.current,
        ...fresh.map((file) => ({
          file,
          fingerprint: fp(file),
          loaded: 0,
          status: "waiting" as const,
        })),
      ];
      setFiles(filesRef.current);
      startedAt.current ??= { t: Date.now(), bytes: 0 };
      for (let i = 0; i < fresh.length; i += 500) {
        const chunk = fresh.slice(i, i + 500);
        try {
          const res = await api<{ batchId: string; tickets: Ticket[] }>("/api/uploads", {
            galleryId,
            batchId: batchRef.current ?? resumeBatch,
            files: chunk.map((f) => ({
              name: f.name,
              size: f.size,
              type: f.type,
              lastModified: f.lastModified,
            })),
          });
          batchRef.current = res.batchId;
          for (const t of res.tickets) {
            if (t.status === "rejected")
              update(t.fingerprint, { status: "rejected", error: t.error, ticket: t });
            else if (t.status === "completed")
              update(t.fingerprint, {
                status: "done",
                ticket: t,
                loaded:
                  filesRef.current.find((f) => f.fingerprint === t.fingerprint)?.file.size ?? 0,
              });
            else update(t.fingerprint, { ticket: t });
          }
        } catch (err) {
          for (const f of chunk)
            update(fp(f), {
              status: "failed",
              error: err instanceof Error ? err.message : "Couldn't start upload",
            });
        }
        persist();
        pump();
      }
      setHideInterrupted(true);
    },
    [galleryId, persist, pump, update],
  );

  const retryFailed = useCallback(() => {
    for (const f of filesRef.current)
      if (f.status === "failed" && f.ticket) update(f.fingerprint, { status: "waiting" });
    pump();
  }, [pump, update]);

  const cancel = useCallback(() => {
    abortRef.current.abort();
    for (const f of filesRef.current) {
      if ((f.status === "waiting" || f.status === "uploading") && f.ticket?.uploadId)
        void api(`/api/uploads/${f.ticket.uploadId}/abort`, {}).catch(() => {});
    }
    filesRef.current = filesRef.current.map((f) =>
      f.status === "waiting" || f.status === "uploading" ? { ...f, status: "canceled" } : f,
    );
    setFiles(filesRef.current);
    writeSaved(galleryId, null);
    batchRef.current = null;
  }, [galleryId]);

  const togglePause = useCallback(() => {
    pausedRef.current = !pausedRef.current;
    setPaused(pausedRef.current);
  }, []);

  const clear = useCallback(() => {
    filesRef.current = filesRef.current.filter(
      (f) => f.status === "waiting" || f.status === "uploading",
    );
    setFiles(filesRef.current);
    if (!filesRef.current.length) {
      batchRef.current = null;
      startedAt.current = null;
    }
  }, []);

  const dismissInterrupted = useCallback(() => {
    writeSaved(galleryId, null);
    setHideInterrupted(true);
  }, [galleryId]);

  useEffect(() => {
    const offline = () => {
      pausedRef.current = true;
      setPaused(true);
    };
    const online = () => {
      pausedRef.current = false;
      setPaused(false);
    };
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (filesRef.current.some((f) => f.status === "uploading" || f.status === "waiting"))
        e.preventDefault();
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, []);

  const summary = useMemo(() => {
    const total = files.length;
    const done = files.filter((f) => f.status === "done").length;
    const failed = files.filter((f) => f.status === "failed");
    const rejected = files.filter((f) => f.status === "rejected");
    const active = files.some((f) => f.status === "waiting" || f.status === "uploading");
    const totalBytes = files
      .filter((f) => f.status !== "rejected" && f.status !== "canceled")
      .reduce((s, f) => s + f.file.size, 0);
    const loaded = files
      .filter((f) => f.status !== "rejected" && f.status !== "canceled")
      .reduce((s, f) => s + f.loaded, 0);
    return {
      total,
      done,
      failed,
      rejected,
      active,
      loaded,
      totalBytes,
      percent: totalBytes ? Math.round((loaded / totalBytes) * 100) : 0,
    };
  }, [files]);

  // Time remaining, recomputed once a second from the average rate since the batch started.
  const progressRef = useRef({ loaded: 0, totalBytes: 0 });
  useEffect(() => {
    progressRef.current = { loaded: summary.loaded, totalBytes: summary.totalBytes };
  }, [summary.loaded, summary.totalBytes]);
  useEffect(() => {
    if (!summary.active) return;
    const id = setInterval(() => {
      const start = startedAt.current;
      const { loaded, totalBytes } = progressRef.current;
      const elapsed = start ? (Date.now() - start.t) / 1000 : 0;
      const rate = elapsed > 3 ? loaded / elapsed : 0;
      setEta(rate ? formatDuration((totalBytes - loaded) / rate) : "");
    }, 1000);
    return () => clearInterval(id);
  }, [summary.active]);

  return {
    files,
    summary: { ...summary, eta },
    paused,
    converting,
    interrupted,
    add,
    retryFailed,
    cancel,
    togglePause,
    clear,
    dismissInterrupted,
  };
}

export type Uploader = ReturnType<typeof useUploader>;

export function UploadPanel({ u }: { u: Uploader }) {
  const { summary } = u;
  const convertingNote =
    u.converting > 0 ? (
      <div className="banner" role="status">
        Converting {u.converting} iPhone photo{u.converting === 1 ? "" : "s"} to JPEG…
      </div>
    ) : null;
  if (convertingNote && !summary.total) return convertingNote;
  if (u.interrupted && !summary.total) {
    return (
      <div className="banner" data-tone="warning" role="status">
        <span>
          An upload was interrupted — {u.interrupted.remaining} of {u.interrupted.total} photos
          didn&apos;t finish. Choose the same photos again to continue where it stopped.
        </span>
        <button className="btn btn-sm" type="button" onClick={u.dismissInterrupted}>
          Dismiss
        </button>
      </div>
    );
  }
  if (!summary.total) return null;
  return (
    <section className="uq" aria-label="Uploads">
      <div className="uq-head" role="status" aria-live="polite">
        <strong>
          {summary.total === summary.rejected.length
            ? `Couldn't add ${summary.total === 1 ? "this photo" : `these ${summary.total} photos`}`
            : summary.active
              ? `Uploading ${summary.done} of ${summary.total - summary.rejected.length}`
              : `Uploaded ${summary.done} of ${summary.total - summary.rejected.length}`}
        </strong>
        <span className="muted">
          {summary.active
            ? u.paused
              ? "Paused"
              : summary.eta
            : summary.failed.length || summary.done === 0
              ? ""
              : "Processing will finish in the background."}
        </span>
        <span style={{ marginLeft: "auto" }} className="row">
          {summary.active && (
            <>
              <button className="btn btn-sm" type="button" onClick={u.togglePause}>
                {u.paused ? "Resume" : "Pause"}
              </button>
              <button className="btn btn-sm btn-quiet" type="button" onClick={u.cancel}>
                Cancel
              </button>
            </>
          )}
          {!summary.active && summary.failed.length > 0 && (
            <button className="btn btn-sm" type="button" onClick={u.retryFailed}>
              Retry {summary.failed.length} failed
            </button>
          )}
          {!summary.active && (
            <button className="btn btn-sm btn-quiet" type="button" onClick={u.clear}>
              Done
            </button>
          )}
        </span>
      </div>
      <div className="progress" aria-hidden="true">
        <span style={{ width: `${summary.percent}%` }} />
      </div>
      {(summary.failed.length > 0 || summary.rejected.length > 0) && (
        <ul className="uq-errors">
          {[...summary.rejected, ...summary.failed].slice(0, 50).map((f) => (
            <li key={f.fingerprint}>
              {f.file.name}: {f.error}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
