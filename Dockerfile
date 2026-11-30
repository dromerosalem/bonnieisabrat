# Base: the PO token provider (no-login bot-check helper for yt-dlp), lives in /app.
FROM brainicism/bgutil-ytdlp-pot-provider:2.0.2
USER root
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates curl \
  && rm -rf /var/lib/apt/lists/* \
  && curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux -o /usr/local/bin/yt-dlp \
  && chmod +x /usr/local/bin/yt-dlp \
  && mkdir -p /etc/yt-dlp/plugins \
  && curl -fsSL https://github.com/Brainicism/bgutil-ytdlp-pot-provider/releases/download/2.0.2/bgutil-ytdlp-pot-provider.zip -o /etc/yt-dlp/plugins/bgutil-ytdlp-pot-provider.zip \
  && printf -- '--js-runtimes node\n' > /etc/yt-dlp.conf
WORKDIR /srv
COPY server.js index.html package.json ./
COPY assets ./assets
USER 1000
ENV HOST=0.0.0.0 PORT=10000
# Token server stays on localhost:4416; yt-dlp's plugin finds it there by default.
ENTRYPOINT []
CMD ["sh", "-c", "node /app/build/main.js & exec node server.js"]
