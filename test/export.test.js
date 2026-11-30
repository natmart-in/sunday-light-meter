// CSV export: the text itself, and where the file goes on each kind of
// browser. Bluefy on iPhone ignores download links (issue #2), so iPhone and
// iPad use the share sheet, then the clipboard, and only then a download link.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { CSV_COLUMNS, readingsToCsv, csvFilename, isAppleTouchDevice, saveTextFile } from '../src/export.js';

const UA = {
  bluefy: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Bluefy/4.3.6',
  iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
  android: 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36',
};

const reading = {
  id: 'a1',
  ts: Date.UTC(2026, 10, 4, 12, 30, 5),
  label: 'desk lamp, "warm" 3000 K',
  model: 'lm4',
  cct: 2987.4,
  lux: 512.34,
  duv: 0.00123,
  tint: -1.26,
  x: 0.43712,
  y: 0.40391,
  Ra: 95.24,
  R: [96, 97, 98, 95, 96, 94, 97, 91, 81.5, 90, 95, 80, 96, 99],
  eml: 280.6,
  cs: 0.3214,
  luxFactor: 1.16,
  flicker: { detected: true, kind: 'pwm', modulationDepth: 12.345, flickerIndex: 0.03456, frequency: 1000.4, risk: 'low-risk' },
};

// A fake page: records what the export did instead of doing it.
function fakeBrowser({ userAgent, maxTouchPoints = 0, share, canShare, clipboard } = {}) {
  const calls = { shared: [], copied: [], downloads: [], revoked: [] };
  const navigator = { userAgent, maxTouchPoints };
  if (share) {
    navigator.canShare = canShare ?? ((data) => Array.isArray(data.files) && data.files.length > 0);
    navigator.share = async (data) => {
      calls.shared.push(data);
      return share(data);
    };
  }
  if (clipboard) {
    navigator.clipboard = {
      writeText: async (text) => {
        calls.copied.push(text);
        return clipboard(text);
      },
    };
  }
  const document = {
    body: { appendChild() {} },
    createElement: () => ({
      click() {
        calls.downloads.push({ href: this.href, download: this.download });
      },
      remove() {},
    }),
  };
  const urls = {
    createObjectURL: (blob) => {
      calls.blob = blob;
      return 'blob:fake';
    },
    revokeObjectURL: (href) => calls.revoked.push(href),
  };
  return { env: { navigator, document, URL: urls }, calls };
}

const job = { text: 'time,label\n1,"a"', filename: 'light-meter-2026-11-04.csv' };
const abort = () => Object.assign(new Error('Share canceled'), { name: 'AbortError' });
const refused = () => Object.assign(new Error('not allowed'), { name: 'NotAllowedError' });

test('CSV: header, one row per reading, quoted label, every column filled', () => {
  const csv = readingsToCsv([reading]);
  const [header, row, ...rest] = csv.split('\n');
  assert.equal(rest.length, 0);
  assert.equal(header, CSV_COLUMNS.join(','));
  assert.equal(
    row,
    '2026-11-04T12:30:05.000Z,"desk lamp, ""warm"" 3000 K",2987,512.3,0.0012,-1.3,0.4371,0.4039,95.2,96.0,97.0,98.0,95.0,96.0,94.0,97.0,91.0,81.5,90.0,95.0,80.0,96.0,99.0,281,0.321,true,12.35,0.0346,1000,pwm,low-risk,lm4,1.1600',
  );
});

test('CSV: readings without CRI, EML, flicker or a lux factor leave those cells empty', () => {
  const bare = { ...reading, label: 'bare', tint: NaN, Ra: null, R: null, eml: null, cs: undefined, luxFactor: undefined, flicker: null, model: 'lm3' };
  const row = readingsToCsv([bare]).split('\n')[1];
  assert.equal(row, `2026-11-04T12:30:05.000Z,"bare",2987,512.3,0.0012,,0.4371,0.4039,${','.repeat(15)},,,,,,,,lm3,1.0000`);
  assert.equal(row.split(',').length, CSV_COLUMNS.length);
});

test('CSV: a flicker capture that found nothing, and one with no dominant frequency', () => {
  const none = { ...reading, label: 'n', flicker: { detected: false, kind: null, modulationDepth: 0, flickerIndex: 0, frequency: 0, risk: 'no-risk' } };
  const broadband = { ...reading, label: 'b', flicker: { ...reading.flicker, kind: 'broadband', frequency: 0 } };
  const rows = readingsToCsv([none, broadband]).split('\n').slice(1);
  assert.ok(rows[0].endsWith(',false,,,,,no-risk,lm4,1.1600'), rows[0]);
  assert.ok(rows[1].endsWith(',true,12.35,0.0346,,broadband,low-risk,lm4,1.1600'), rows[1]);
});

test('an empty log is just the header', () => {
  assert.equal(readingsToCsv([]), CSV_COLUMNS.join(','));
});

test('file name carries the date', () => {
  assert.equal(csvFilename(new Date(Date.UTC(2026, 10, 30, 9))), 'light-meter-2026-11-30.csv');
});

test('iPhone and iPad are picked out; Mac, Windows and Android are not', () => {
  assert.equal(isAppleTouchDevice({ userAgent: UA.bluefy, maxTouchPoints: 5 }), true);
  assert.equal(isAppleTouchDevice({ userAgent: UA.iphoneSafari, maxTouchPoints: 5 }), true);
  assert.equal(isAppleTouchDevice({ userAgent: UA.ipad, maxTouchPoints: 5 }), true);
  assert.equal(isAppleTouchDevice({ userAgent: UA.mac, maxTouchPoints: 0 }), false);
  assert.equal(isAppleTouchDevice({ userAgent: UA.windows, maxTouchPoints: 10 }), false);
  assert.equal(isAppleTouchDevice({ userAgent: UA.android, maxTouchPoints: 5 }), false);
  assert.equal(isAppleTouchDevice(null), false);
});

test('Bluefy on iPhone: the CSV goes to the share sheet as a file, no download link', async () => {
  const { env, calls } = fakeBrowser({ userAgent: UA.bluefy, maxTouchPoints: 5, share: () => undefined, clipboard: () => undefined });
  assert.equal(await saveTextFile(job, env), 'shared');
  assert.equal(calls.shared.length, 1);
  assert.deepEqual(Object.keys(calls.shared[0]), ['files']);
  const [file] = calls.shared[0].files;
  assert.equal(file.name, 'light-meter-2026-11-04.csv');
  assert.equal(file.type, 'text/csv');
  assert.equal(await file.text(), job.text);
  assert.equal(calls.downloads.length, 0);
  assert.equal(calls.copied.length, 0);
});

test('iPad (reports as a Mac with touch) uses the share sheet too', async () => {
  const { env, calls } = fakeBrowser({ userAgent: UA.ipad, maxTouchPoints: 5, share: () => undefined });
  assert.equal(await saveTextFile(job, env), 'shared');
  assert.equal(calls.downloads.length, 0);
});

test('closing the share sheet is not an error and triggers nothing else', async () => {
  const { env, calls } = fakeBrowser({ userAgent: UA.bluefy, maxTouchPoints: 5, share: () => Promise.reject(abort()), clipboard: () => undefined });
  assert.equal(await saveTextFile(job, env), 'cancelled');
  assert.equal(calls.copied.length, 0);
  assert.equal(calls.downloads.length, 0);
});

test('iPhone where the share sheet fails: the CSV is copied to the clipboard', async () => {
  const { env, calls } = fakeBrowser({ userAgent: UA.bluefy, maxTouchPoints: 5, share: () => Promise.reject(refused()), clipboard: () => undefined });
  assert.equal(await saveTextFile(job, env), 'copied');
  assert.deepEqual(calls.copied, [job.text]);
  assert.equal(calls.downloads.length, 0);
});

test('iPhone with no file sharing: clipboard', async () => {
  const noFiles = fakeBrowser({ userAgent: UA.bluefy, maxTouchPoints: 5, share: () => undefined, canShare: () => false, clipboard: () => undefined });
  assert.equal(await saveTextFile(job, noFiles.env), 'copied');
  assert.equal(noFiles.calls.shared.length, 0);

  const throws = fakeBrowser({
    userAgent: UA.bluefy,
    maxTouchPoints: 5,
    share: () => undefined,
    canShare: () => {
      throw new TypeError('files');
    },
    clipboard: () => undefined,
  });
  assert.equal(await saveTextFile(job, throws.env), 'copied');

  const noShare = fakeBrowser({ userAgent: UA.bluefy, maxTouchPoints: 5, clipboard: () => undefined });
  assert.equal(await saveTextFile(job, noShare.env), 'copied');
});

test('iPhone with neither share sheet nor clipboard still tries the download link', async () => {
  const { env, calls } = fakeBrowser({ userAgent: UA.bluefy, maxTouchPoints: 5, clipboard: () => Promise.reject(refused()) });
  assert.equal(await saveTextFile(job, env), 'downloaded');
  assert.equal(calls.downloads.length, 1);
});

test('desktop and Android keep the download link, even where the browser can share files', async () => {
  for (const [name, maxTouchPoints] of [['windows', 0], ['mac', 0], ['android', 5]]) {
    const { env, calls } = fakeBrowser({ userAgent: UA[name], maxTouchPoints, share: () => undefined, clipboard: () => undefined });
    assert.equal(await saveTextFile(job, env), 'downloaded', name);
    assert.equal(calls.shared.length, 0, name);
    assert.equal(calls.copied.length, 0, name);
    assert.deepEqual(calls.downloads, [{ href: 'blob:fake', download: 'light-meter-2026-11-04.csv' }], name);
    assert.equal(calls.blob.type, 'text/csv', name);
    assert.equal(await calls.blob.text(), job.text, name);
    await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(calls.revoked, ['blob:fake'], name);
  }
});
