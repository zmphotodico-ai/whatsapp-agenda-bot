# Imagem oficial do Puppeteer já contém Chrome e as bibliotecas nativas.
FROM ghcr.io/puppeteer/puppeteer:latest
USER root
WORKDIR /app
ENV PUPPETEER_SKIP_DOWNLOAD=true
RUN set -eux; chrome="$(find /home/pptruser/.cache/puppeteer -type f -path '*/chrome-linux64/chrome' -print -quit)"; test -n "$chrome"; ln -s "$chrome" /usr/local/bin/amigo-chrome
ENV PUPPETEER_EXECUTABLE_PATH=/usr/local/bin/amigo-chrome
COPY package*.json ./
RUN npm install --omit=dev
COPY . .
CMD ["node", "amigo-secreto.js"]
