FROM node:22-bookworm-slim

# Install Python 3, pip, venv, and LibreOffice headless for 1:1 Office document conversions
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-pip \
    python3-venv \
    libreoffice-writer \
    libreoffice-calc \
    fonts-dejavu-core \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# 1. Install frontend dependencies & build production dist/
COPY package.json package-lock.json ./
RUN npm ci

COPY index.html vite.config.js tailwind.config.js postcss.config.js ./
COPY public ./public
COPY scripts ./scripts
COPY src ./src
RUN npm run build

# 2. Install backend Node dependencies (includes Sharp, ffmpeg-static, ffprobe-static)
COPY server/package.json server/package-lock.json ./server/
RUN npm --prefix server ci --omit=dev

# 3. Create Python venv & install PDF / Document processing libraries
COPY server/requirements.txt ./server/requirements.txt
RUN python3 -m venv /app/server/.venv \
  && /app/server/.venv/bin/pip install --no-cache-dir -r /app/server/requirements.txt

# 4. Copy backend source code
COPY server/src ./server/src
COPY server/python ./server/python

ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000

CMD ["node", "server/src/index.js"]
