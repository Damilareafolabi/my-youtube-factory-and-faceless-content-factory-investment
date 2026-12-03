import { apiFetch, getAuthHeaders, refreshAuthSession } from './api';

export interface DownloadProgress {
  loadedBytes: number;
  totalBytes: number;
  percent: number | null;
}

export interface DownloadOutcome {
  status: 'completed' | 'needs_confirmation' | 'cancelled' | 'failed';
  bytesReceived: number;
  message: string;
  attemptId?: string;
}

function sanitizeFilename(title: string, suffix: string): string {
  const slug = (title || 'video')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  return `${slug || 'video'}${suffix}`;
}

const ASSET_SUFFIX: Record<string, string> = {
  mp4: '.mp4',
  audio: '-audio.mp3',
  zip: '-publishing-package.zip',
  'thumbnail-png': '-thumbnail.png',
  'thumbnail-jpg': '-thumbnail.jpg',
  subtitles: '-subtitles.srt',
  vtt: '-subtitles.vtt',
  script: '-script.txt',
  description: '-description.txt',
  metadata: '-metadata.json',
  'policy-report': '-policy-report.txt',
};

async function streamResponseToSavePickerOrBlob(
  res: Response,
  suggestedName: string,
  onProgress?: (p: DownloadProgress) => void
): Promise<{
  saved: boolean;
  cancelled: boolean;
  verifiedMethod: 'file_system_access' | 'blob_stream';
  bytesReceived: number;
}> {
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/html')) {
    throw new Error(
      'Session security check intercepted this request. Refresh your session and retry.'
    );
  }

  const totalBytes = Number(res.headers.get('content-length') || 0);

  const win = window as unknown as {
    showSaveFilePicker?: (opts: {
      suggestedName: string;
    }) => Promise<{ createWritable: () => Promise<WritableStream> }>;
  };

  if (typeof win.showSaveFilePicker === 'function' && res.body) {
    try {
      const handle = await win.showSaveFilePicker({ suggestedName });
      const writable = await handle.createWritable();
      let loadedBytes = 0;

      const progressTransform = new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          loadedBytes += chunk.byteLength;
          onProgress?.({
            loadedBytes,
            totalBytes,
            percent: totalBytes > 0 ? Math.min(100, Math.round((loadedBytes / totalBytes) * 100)) : null,
          });
          controller.enqueue(chunk);
        },
      });

      await res.body.pipeThrough(progressTransform).pipeTo(writable);
      return {
        saved: loadedBytes > 0,
        cancelled: false,
        verifiedMethod: 'file_system_access',
        bytesReceived: loadedBytes,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return {
          saved: false,
          cancelled: true,
          verifiedMethod: 'file_system_access',
          bytesReceived: 0,
        };
      }
      // In sandboxed iframes showSaveFilePicker throws SecurityError — fall through to Blob download
    }
  }

  if (res.body) {
    const reader = res.body.getReader();
    const chunks: BlobPart[] = [];
    let loadedBytes = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        loadedBytes += value.byteLength;
        onProgress?.({
          loadedBytes,
          totalBytes,
          percent: totalBytes > 0 ? Math.min(100, Math.round((loadedBytes / totalBytes) * 100)) : null,
        });
      }
    }

    const blob = new Blob(chunks, { type: contentType || 'application/octet-stream' });
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = suggestedName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
    return {
      saved: loadedBytes > 0 && (totalBytes === 0 || loadedBytes >= totalBytes),
      cancelled: false,
      verifiedMethod: 'blob_stream',
      bytesReceived: loadedBytes,
    };
  }

  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = suggestedName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  return {
    saved: blob.size > 0,
    cancelled: false,
    verifiedMethod: 'blob_stream',
    bytesReceived: blob.size,
  };
}

export async function confirmDownloadAttempt(
  videoId: string,
  attemptId: string,
  saved: boolean
): Promise<void> {
  await apiFetch(`/api/videos/${videoId}/downloads/${attemptId}/ack`, {
    method: 'POST',
    body: JSON.stringify({
      status: saved ? 'completed' : 'failed',
      confirmedBy: 'user_manual',
      errorMessage: saved ? undefined : 'User indicated file did not save cleanly.',
    }),
  });
}

export async function downloadPrivateAsset(params: {
  videoId: string;
  asset: string;
  title: string;
  onProgress?: (p: DownloadProgress) => void;
}): Promise<DownloadOutcome> {
  await refreshAuthSession(false);

  const attempt = await apiFetch<{ attemptId: string }>(
    `/api/videos/${params.videoId}/downloads/start`,
    {
      method: 'POST',
      body: JSON.stringify({ asset: params.asset }),
    }
  );

  const tokenRes = await apiFetch<{ token: string }>(
    `/api/videos/${params.videoId}/download-token`,
    {
      method: 'POST',
      body: JSON.stringify({ asset: params.asset }),
    }
  );

  let res = await fetch(`/api/videos/${params.videoId}/download/${params.asset}`, {
    method: 'GET',
    headers: {
      ...getAuthHeaders(),
      'x-download-token': tokenRes.token,
    },
    credentials: 'same-origin',
  });

  if (res.status === 401) {
    const renewed = await refreshAuthSession(true);
    if (renewed) {
      const freshToken = await apiFetch<{ token: string }>(
        `/api/videos/${params.videoId}/download-token`,
        {
          method: 'POST',
          body: JSON.stringify({ asset: params.asset }),
        }
      );
      res = await fetch(`/api/videos/${params.videoId}/download/${params.asset}`, {
        method: 'GET',
        headers: {
          ...getAuthHeaders(),
          'x-download-token': freshToken.token,
        },
        credentials: 'same-origin',
      });
    }
  }

  if (!res.ok) {
    let msg = `Download failed (${res.status})`;
    try {
      const err = (await res.json()) as { error?: string };
      if (err.error) msg = err.error;
    } catch {
      // ignore
    }
    await apiFetch(`/api/videos/${params.videoId}/downloads/${attempt.attemptId}/ack`, {
      method: 'POST',
      body: JSON.stringify({ status: 'failed', errorMessage: msg }),
    }).catch(() => undefined);
    return {
      status: 'failed',
      bytesReceived: 0,
      message: msg,
      attemptId: attempt.attemptId,
    };
  }

  const filename = sanitizeFilename(params.title, ASSET_SUFFIX[params.asset] || '.bin');
  const streamed = await streamResponseToSavePickerOrBlob(res, filename, params.onProgress);

  if (streamed.cancelled) {
    await apiFetch(`/api/videos/${params.videoId}/downloads/${attempt.attemptId}/ack`, {
      method: 'POST',
      body: JSON.stringify({ status: 'failed', errorMessage: 'User cancelled save dialog.' }),
    }).catch(() => undefined);
    return {
      status: 'cancelled',
      bytesReceived: 0,
      message: 'Save dialog cancelled.',
      attemptId: attempt.attemptId,
    };
  }

  const finalAckStatus = streamed.saved ? 'completed' : 'needs_confirmation';
  await apiFetch(`/api/videos/${params.videoId}/downloads/${attempt.attemptId}/ack`, {
    method: 'POST',
    body: JSON.stringify({
      status: finalAckStatus,
      bytesReceived: streamed.bytesReceived,
      confirmedBy: streamed.verifiedMethod,
    }),
  }).catch(() => undefined);

  return {
    status: finalAckStatus,
    bytesReceived: streamed.bytesReceived,
    message: streamed.saved
      ? `Downloaded ${filename} cleanly.`
      : `Browser initiated download of ${filename}. Please verify it saved to disk.`,
    attemptId: attempt.attemptId,
  };
}

export async function downloadPickupZip(params: {
  mode: string;
  date?: string;
  startDate?: string;
  endDate?: string;
  onlyUndownloaded?: boolean;
  packageKind?: 'full' | 'audio_kits';
  onProgress?: (p: DownloadProgress) => void;
}): Promise<DownloadOutcome> {
  await refreshAuthSession(false);

  const tokenRes = await apiFetch<{ token: string }>('/api/pickup/download-token', {
    method: 'POST',
    body: JSON.stringify({ mode: params.mode }),
  });

  const res = await fetch('/api/pickup/download', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
      'x-download-token': tokenRes.token,
    },
    credentials: 'same-origin',
    body: JSON.stringify({
      mode: params.mode,
      date: params.date,
      startDate: params.startDate,
      endDate: params.endDate,
      onlyUndownloaded: params.onlyUndownloaded,
      packageKind: params.packageKind,
    }),
  });

  if (!res.ok) {
    let msg = `Pickup ZIP download failed (${res.status})`;
    try {
      const err = (await res.json()) as { error?: string };
      if (err.error) msg = err.error;
    } catch {
      // ignore
    }
    return { status: 'failed', bytesReceived: 0, message: msg };
  }

  const includedIds = (res.headers.get('x-included-video-ids') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const attempts: Array<{ videoId: string; attemptId: string }> = [];
  for (const vid of includedIds) {
    try {
      const a = await apiFetch<{ attemptId: string }>(`/api/videos/${vid}/downloads/start`, {
        method: 'POST',
        body: JSON.stringify({ asset: params.packageKind === 'audio_kits' ? 'audio-kits-zip' : 'pickup-zip' }),
      });
      attempts.push({ videoId: vid, attemptId: a.attemptId });
    } catch {
      // non-fatal
    }
  }

  const zipName =
    params.packageKind === 'audio_kits'
      ? `Tubamintai-Bulk-Audios-Kits-${params.date || params.mode}.zip`
      : `SimeonJr-YouTube-Factory-${params.date || params.mode}.zip`;

  const streamed = await streamResponseToSavePickerOrBlob(
    res,
    zipName,
    params.onProgress
  );

  if (streamed.cancelled) {
    for (const a of attempts) {
      await apiFetch(`/api/videos/${a.videoId}/downloads/${a.attemptId}/ack`, {
        method: 'POST',
        body: JSON.stringify({ status: 'failed', errorMessage: 'User cancelled save dialog.' }),
      }).catch(() => undefined);
    }
    return { status: 'cancelled', bytesReceived: 0, message: 'Download cancelled by user.' };
  }

  const ackStatus = streamed.saved ? 'completed' : 'needs_confirmation';
  for (const a of attempts) {
    await apiFetch(`/api/videos/${a.videoId}/downloads/${a.attemptId}/ack`, {
      method: 'POST',
      body: JSON.stringify({
        status: ackStatus,
        bytesReceived: streamed.bytesReceived,
        confirmedBy: streamed.verifiedMethod,
      }),
    }).catch(() => undefined);
  }

  return {
    status: ackStatus,
    bytesReceived: streamed.bytesReceived,
    message: streamed.saved
      ? `Downloaded ZIP package covering ${includedIds.length} video${includedIds.length === 1 ? '' : 's'}.`
      : `Browser initiated ZIP package download for ${includedIds.length} videos. Please confirm once saved.`,
  };
}

export async function downloadBatchZip(params: {
  videoIds: string[];
  onProgress?: (p: DownloadProgress) => void;
}): Promise<DownloadOutcome> {
  await refreshAuthSession(false);

  const tokenRes = await apiFetch<{ token: string }>('/api/videos/batch-download-token', {
    method: 'POST',
    body: JSON.stringify({ count: params.videoIds.length }),
  });

  const attempts: Array<{ videoId: string; attemptId: string }> = [];
  for (const vid of params.videoIds) {
    try {
      const a = await apiFetch<{ attemptId: string }>(`/api/videos/${vid}/downloads/start`, {
        method: 'POST',
        body: JSON.stringify({ asset: 'batch-zip' }),
      });
      attempts.push({ videoId: vid, attemptId: a.attemptId });
    } catch {
      // non-fatal
    }
  }

  let res = await fetch('/api/videos/batch-download', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
      'x-download-token': tokenRes.token,
    },
    credentials: 'same-origin',
    body: JSON.stringify({ videoIds: params.videoIds }),
  });

  if (res.status === 401) {
    const renewed = await refreshAuthSession(true);
    if (renewed) {
      const freshToken = await apiFetch<{ token: string }>('/api/videos/batch-download-token', {
        method: 'POST',
        body: JSON.stringify({ count: params.videoIds.length }),
      });
      res = await fetch('/api/videos/batch-download', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders(),
          'x-download-token': freshToken.token,
        },
        credentials: 'same-origin',
        body: JSON.stringify({ videoIds: params.videoIds }),
      });
    }
  }

  if (!res.ok) {
    let msg = `Batch download failed (${res.status})`;
    try {
      const err = (await res.json()) as { error?: string };
      if (err.error) msg = err.error;
    } catch {
      // ignore
    }
    for (const a of attempts) {
      await apiFetch(`/api/videos/${a.videoId}/downloads/${a.attemptId}/ack`, {
        method: 'POST',
        body: JSON.stringify({ status: 'failed', errorMessage: msg }),
      }).catch(() => undefined);
    }
    return { status: 'failed', bytesReceived: 0, message: msg };
  }

  const streamed = await streamResponseToSavePickerOrBlob(
    res,
    `simeonjr-factory-batch-${Date.now()}.zip`,
    params.onProgress
  );

  if (streamed.cancelled) {
    for (const a of attempts) {
      await apiFetch(`/api/videos/${a.videoId}/downloads/${a.attemptId}/ack`, {
        method: 'POST',
        body: JSON.stringify({ status: 'failed', errorMessage: 'User cancelled save dialog.' }),
      }).catch(() => undefined);
    }
    return { status: 'cancelled', bytesReceived: 0, message: 'Batch ZIP cancelled.' };
  }

  const ackStatus = streamed.saved ? 'completed' : 'needs_confirmation';
  for (const a of attempts) {
    await apiFetch(`/api/videos/${a.videoId}/downloads/${a.attemptId}/ack`, {
      method: 'POST',
      body: JSON.stringify({
        status: ackStatus,
        bytesReceived: streamed.bytesReceived,
        confirmedBy: streamed.verifiedMethod,
      }),
    }).catch(() => undefined);
  }

  return {
    status: ackStatus,
    bytesReceived: streamed.bytesReceived,
    message: streamed.saved
      ? `Downloaded batch ZIP package (${params.videoIds.length} videos).`
      : `Browser initiated batch ZIP download (${params.videoIds.length} videos).`,
  };
}
