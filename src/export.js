// Reading log export.
//
// Desktop and Android browsers save a file through a download link. Every
// iPhone and iPad browser is a WKWebView underneath, and the ones that add
// Web Bluetooth (Bluefy, WebBLE) ignore download links: the tap does nothing.
// There the file goes to the iOS share sheet instead (Save to Files, Numbers,
// Mail), and if the sheet is not available the text is copied to the
// clipboard.

export const CSV_COLUMNS = ['time', 'label', 'cct_k', 'lux', 'duv', 'tint', 'x', 'y', 'cri_ra', ...Array.from({ length: 14 }, (_, i) => `r${i + 1}`), 'eml', 'cs', 'flicker_detected', 'flicker_pct', 'flicker_index', 'flicker_hz', 'flicker_kind', 'flicker_risk', 'meter', 'lux_factor'];

const csvQuote = (s) => `"${String(s).replace(/"/g, '""')}"`;

/** The reading log as CSV text, one row per logged reading, oldest first. */
export function readingsToCsv(readings) {
  const lines = [CSV_COLUMNS.join(',')];
  for (const c of readings) {
    const flickerFound = c.flicker && c.flicker.detected !== false;
    lines.push(
      [
        new Date(c.ts).toISOString(),
        csvQuote(c.label),
        c.cct.toFixed(0),
        c.lux.toFixed(1),
        c.duv.toFixed(4),
        Number.isFinite(c.tint) ? c.tint.toFixed(1) : '',
        c.x.toFixed(4),
        c.y.toFixed(4),
        c.Ra === null ? '' : c.Ra.toFixed(1),
        ...Array.from({ length: 14 }, (_, i) => (c.R ? c.R[i].toFixed(1) : '')),
        c.eml === null || c.eml === undefined ? '' : c.eml.toFixed(0),
        c.cs === null || c.cs === undefined ? '' : c.cs.toFixed(3),
        c.flicker ? String(c.flicker.detected !== false) : '',
        flickerFound ? c.flicker.modulationDepth.toFixed(2) : '',
        flickerFound ? c.flicker.flickerIndex.toFixed(4) : '',
        flickerFound && c.flicker.frequency > 0 ? c.flicker.frequency.toFixed(0) : '',
        c.flicker ? c.flicker.kind || '' : '',
        c.flicker ? c.flicker.risk : '',
        c.model,
        (c.luxFactor ?? 1).toFixed(4),
      ].join(','),
    );
  }
  return lines.join('\n');
}

export function csvFilename(date = new Date()) {
  return `light-meter-${date.toISOString().slice(0, 10)}.csv`;
}

/** iPhone, iPod touch or iPad. iPadOS calls itself a Mac, but a Mac has no touch points. */
export function isAppleTouchDevice(nav) {
  if (!nav) return false;
  const ua = nav.userAgent || '';
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1);
}

/**
 * Hand a text file to the user. Call it straight from a click handler: the
 * share sheet and the clipboard both need the user's tap.
 * Resolves to how it went: 'shared', 'cancelled' (share sheet dismissed),
 * 'copied' (clipboard) or 'downloaded' (download link clicked).
 * `env` swaps the browser globals in tests.
 */
export async function saveTextFile({ text, filename, type = 'text/csv' }, env = {}) {
  const nav = env.navigator ?? (typeof navigator !== 'undefined' ? navigator : null);
  const doc = env.document ?? (typeof document !== 'undefined' ? document : null);
  const urls = env.URL ?? URL;

  if (isAppleTouchDevice(nav)) {
    if (typeof nav.share === 'function' && typeof nav.canShare === 'function') {
      const file = new File([text], filename, { type });
      let shareable = false;
      try {
        shareable = nav.canShare({ files: [file] });
      } catch (_) {
        // an old WebKit that knows canShare but not files
      }
      if (shareable) {
        try {
          await nav.share({ files: [file] });
          return 'shared';
        } catch (err) {
          if (err && err.name === 'AbortError') return 'cancelled';
          // the sheet failed to open: try the clipboard
        }
      }
    }
    if (nav.clipboard && typeof nav.clipboard.writeText === 'function') {
      try {
        await nav.clipboard.writeText(text);
        return 'copied';
      } catch (_) {
        // no clipboard access: the download link is all that is left
      }
    }
  }

  const a = doc.createElement('a');
  a.href = urls.createObjectURL(new Blob([text], { type }));
  a.download = filename;
  doc.body.appendChild(a);
  a.click();
  setTimeout(() => {
    urls.revokeObjectURL(a.href);
    a.remove();
  }, 0);
  return 'downloaded';
}
