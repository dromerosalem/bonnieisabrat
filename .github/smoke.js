// Runs inside the packaged app's exe (ELECTRON_RUN_AS_NODE=1) on the Windows build machine:
// serves the page and runs a real download with the bundled yt-dlp.exe, ffmpeg.exe and JS runtime.
const path = require('path');

const res = path.resolve('dist/win-unpacked/resources');
const bin = path.join(res, 'bin');
process.env.YT_DLP = path.join(bin, 'yt-dlp.exe');
process.env.PATH = bin + path.delimiter + process.env.PATH;
process.env.YT_DLP_JS = `node:${process.execPath}`;
const { server } = require(path.join(res, 'app.asar', 'server.js'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

server.listen(0, '127.0.0.1', async () => {
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const p of ['/', '/assets/plush-hero.jpg']) {
    const r = await fetch(base + p);
    if (!r.ok) { console.error(`${p} -> ${r.status}`); process.exit(1); }
  }
  const { id } = await (await fetch(base + '/api/jobs', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', mp4: true, mp3: true })
  })).json();
  let job;
  do { await sleep(2000); job = await (await fetch(`${base}/api/jobs/${id}`)).json(); } while (job.status === 'running');
  console.log(JSON.stringify(job, null, 2));
  // GitHub's machines are cloud IPs, which YouTube often blocks; that is not an app bug.
  if (job.status === 'error' && /403|bot|Sign in/i.test(job.error)) {
    console.log('::warning::YouTube blocked the build machine (cloud IP); download path not verified here');
    process.exit(0);
  }
  process.exit(job.status === 'done' && job.files.length === 2 ? 0 : 1);
});
