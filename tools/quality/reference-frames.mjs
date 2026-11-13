import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';

const { values } = parseArgs({ options: { input: { type: 'string' }, source: { type: 'string' }, times: { type: 'string', default: 'auto' }, channel: { type: 'string', default: 'chrome' }, output: { type: 'string', default: '_workspace/reference-frames' } } });
assert.ok(values.input, 'Pass --input <local reference video>');
const bytes = await readFile(resolve(values.input));
assert.ok(bytes.length > 0 && bytes.length < 128 * 1024 * 1024, 'Review clips must be smaller than 128 MiB');
if (values.source) assert.equal(new URL(values.source).protocol, 'https:');
const output = resolve(values.output, new Date().toISOString().replace(/[:.]/g, '-'));
await mkdir(output, { recursive: true });
const server = createServer((req, res) => {
  if (req.url === '/reference.mp4') {
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    if (range) {
      const start = Number(range[1]), end = Math.min(bytes.length - 1, range[2] ? Number(range[2]) : bytes.length - 1);
      if (start > end || start >= bytes.length) { res.writeHead(416); res.end(); return; }
      res.writeHead(206, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${bytes.length}`, 'content-length': end - start + 1 });
      res.end(bytes.subarray(start, end + 1));
    } else { res.writeHead(200, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-length': bytes.length }); res.end(bytes); }
  }
  else { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><title>Local reference frame inspection</title><video muted preload="auto" src="/reference.mp4"></video>'); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const browser = await chromium.launch({ headless: true, channel: values.channel });
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.waitForFunction(() => document.querySelector('video').readyState >= 2);
  const duration = await page.$eval('video', video => video.duration);
  console.log(`[reference] Decoding ${duration.toFixed(3)} seconds of the actual source clip`);
  const times = values.times === 'auto' ? Array.from({ length: 8 }, (_, i) => duration * (i + .5) / 8) : values.times.split(',').map(Number);
  assert.ok(times.every(time => Number.isFinite(time) && time >= 0 && time < duration), `Times must be within the ${duration}s video`);
  const frames = [];
  for (const time of times) {
    const frame = await page.evaluate(async time => {
      const video = document.querySelector('video');
      await new Promise(done => { video.addEventListener('seeked', done, { once: true }); video.currentTime = time; });
      return await new Promise((done, reject) => {
        const timeout = setTimeout(() => reject(new Error('No decoded reference frame')), 15_000);
        const take = (_now, info) => {
          if (Math.abs(info.mediaTime - time) > .12) { video.requestVideoFrameCallback(take); return; }
          clearTimeout(timeout);
          video.pause();
          const canvas = document.createElement('canvas'); canvas.width = video.videoWidth; canvas.height = video.videoHeight;
          canvas.getContext('2d').drawImage(video, 0, 0);
          done({ requestedTime: time, decodedFrameTime: info.mediaTime, width: canvas.width, height: canvas.height, data: canvas.toDataURL('image/png').split(',')[1] });
        };
        video.requestVideoFrameCallback(take);
        video.play().catch(reject);
      });
    }, time);
    const png = Buffer.from(frame.data, 'base64'), file = `frame-${frames.length + 1}.png`;
    assert.ok(Math.abs(frame.decodedFrameTime - time) <= .12, 'Decoded reference time differs from requested shot');
    await writeFile(resolve(output, file), png);
    delete frame.data;
    frames.push({ ...frame, file, sha256: createHash('sha256').update(png).digest('hex') });
  }
  const report = { source: { file: basename(values.input), url: values.source ?? null, sha256: createHash('sha256').update(bytes).digest('hex'), duration }, frames, associationWithUserVideo: 'related official clip; exact YouTube playback equivalence not verified' };
  await writeFile(resolve(output, 'frames.json'), JSON.stringify(report, null, 2));
  await page.evaluate(() => { document.querySelector('video').remove(); document.body.style.cssText = 'margin:0;padding:12px;background:#15191e;color:white;display:grid;grid-template-columns:1fr 1fr;gap:12px;font:16px sans-serif'; });
  for (const frame of frames) {
    const data = (await readFile(resolve(output, frame.file))).toString('base64');
    await page.evaluate(({ frame, data }) => { const section = document.createElement('section'); const image = document.createElement('img'); image.src = `data:image/png;base64,${data}`; image.style.width = '100%'; const label = document.createElement('div'); label.textContent = `${frame.file} · decoded ${frame.decodedFrameTime.toFixed(3)} s`; section.append(image, label); document.body.append(section); }, { frame, data });
  }
  await page.screenshot({ path: resolve(output, 'contact-sheet.png'), fullPage: true });
  console.log(JSON.stringify({ output, source: report.source, frames: frames.map(({ file, decodedFrameTime }) => ({ file, decodedFrameTime })) }, null, 2));
} finally { await browser.close(); server.closeAllConnections(); await new Promise(done => server.close(done)); }
