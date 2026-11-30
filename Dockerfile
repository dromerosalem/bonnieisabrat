FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates curl \
  && rm -rf /var/lib/apt/lists/* \
  && curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux -o /usr/local/bin/yt-dlp \
  && chmod +x /usr/local/bin/yt-dlp
WORKDIR /app
COPY server.js index.html package.json ./
COPY assets ./assets
ENV HOST=0.0.0.0 PORT=10000
# yt-dlp needs a JS runtime for YouTube; node is here. Optional cookies come from Render's secret file.
CMD echo "--js-runtimes node" > /etc/yt-dlp.conf \
  && if [ -f /etc/secrets/cookies.txt ]; then cp /etc/secrets/cookies.txt /tmp/cookies.txt && echo "--cookies /tmp/cookies.txt" >> /etc/yt-dlp.conf; fi \
  && exec node server.js
