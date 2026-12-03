function showToast(msg, isError) {
  var el = document.getElementById('toast');
  if (!el) return;
  el.style.display = 'block';
  el.style.borderColor = isError ? 'rgba(239,68,68,0.4)' : 'rgba(16,185,129,0.4)';
  el.textContent = msg;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function loadDashboard() {
  try {
    var res = await fetch('/api/autopilot/dashboard');
    var data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Failed to load dashboard.');

    document.getElementById('db-driver').textContent = data.database.zeroCostLocal
      ? 'SQLite ($0.00/mo)'
      : data.database.driver;
    document.getElementById('media-stack').textContent = data.mediaStack.zeroCostMode
      ? 'FFmpeg + Free TTS ($0.00)'
      : 'Pro Adapters Active';
    document.getElementById('channel-count').textContent = String(data.channels.length);
    document.getElementById('job-count').textContent = String(data.jobs.length);

    var channelsBody = document.getElementById('channels-body');
    channelsBody.innerHTML = data.channels
      .map(function (c) {
        return (
          '<tr>' +
          '<td><strong>' + escapeHtml(c.channel_name) + '</strong></td>' +
          '<td>' + escapeHtml(c.niche_prompt) + '</td>' +
          '<td class="mono">' + c.long_per_week + 'L · ' + c.shorts_per_week + 'S / wk @ ' + c.publish_hour_utc + ':00 UTC</td>' +
          '<td>' + (c.has_refresh_token ? '<span class="status-ok">Stored</span>' : '<span class="status-warn">Not connected</span>') + '</td>' +
          '<td>' + (c.is_active ? '<span class="status-ok">ACTIVE</span>' : '<span class="status-warn">PAUSED</span>') + '</td>' +
          '<td><a class="btn" href="/auth/youtube?channelId=' + encodeURIComponent(c.id) + '">Connect OAuth</a></td>' +
          '</tr>'
        );
      })
      .join('');

    var jobsBody = document.getElementById('jobs-body');
    jobsBody.innerHTML =
      data.jobs.length === 0
        ? '<tr><td colspan="5" style="color:#a1a1aa">No jobs queued yet. Click "Run 7-to-1 Queue Refill" above to start.</td></tr>'
        : data.jobs
            .map(function (j) {
              return (
                '<tr>' +
                '<td class="mono">' + escapeHtml(j.channel_id) + '</td>' +
                '<td class="mono">' + escapeHtml(j.format) + '</td>' +
                '<td>' + escapeHtml(j.topic) + '</td>' +
                '<td class="mono">' + escapeHtml(j.status) + '</td>' +
                '<td class="mono">' + (j.youtube_video_id ? '<a href="https://youtube.com/watch?v=' + encodeURIComponent(j.youtube_video_id) + '" target="_blank">' + escapeHtml(j.youtube_video_id) + '</a>' : '—') + '</td>' +
                '</tr>'
              );
            })
            .join('');
  } catch (err) {
    showToast(err.message || 'Unable to load autopilot dashboard.', true);
  }
}

document.getElementById('btn-refill').addEventListener('click', async function () {
  var btn = this;
  btn.disabled = true;
  btn.textContent = 'Running Refill & Upload Tick...';
  try {
    var res = await fetch('/api/autopilot/refill', { method: 'POST' });
    var data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Refill failed');
    showToast(
      'Tick complete · Queued: ' + data.queuedCount + ' · Uploaded: ' + data.uploadedCount +
      (data.refilledChannels.length ? ' · Refilled: ' + data.refilledChannels.join(', ') : ''),
      false
    );
    await loadDashboard();
  } catch (err) {
    showToast(err.message || 'Refill error', true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Run 7-to-1 Queue Refill & Upload Tick';
  }
});

var params = new URLSearchParams(window.location.search);
if (params.get('oauth') === 'success') {
  showToast('YouTube Brand Account connected: ' + (params.get('channel') || 'Success'), false);
} else if (params.get('oauth') === 'error') {
  showToast('YouTube OAuth error: ' + (params.get('message') || 'Unknown error'), true);
}

loadDashboard();
