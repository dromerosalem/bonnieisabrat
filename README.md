# Plushie Downloader

A cosy Windows app that saves YouTube videos as MP4 or MP3 into the Downloads folder.

- **Get it:** the download page on Vercel (`site/`) links to the latest installer on GitHub Releases.
- **Build:** every push to `main` that touches the app builds `Plushie-Setup.exe` on a Windows machine
  in GitHub Actions (`.github/workflows/windows.yml`), smoke-tests it and publishes a release.
- **Develop on a Mac:** `npm install`, `npx install-electron`, then `npm start` (needs `yt-dlp` and `ffmpeg` on PATH).
- **Tests:** `npm test`.
