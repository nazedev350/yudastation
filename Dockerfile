# Dockerfile ini dibuat untuk di-build dengan context folder ROOT yudastation/ (bukan dari dalam backend/),
# karena perlu meng-copy folder frontend/ juga. fly.toml di folder ini sudah diarahkan ke context yang benar.
FROM node:20-slim

WORKDIR /app

COPY backend/package.json backend/package-lock.json* ./
RUN npm install --omit=dev

COPY backend/server.js backend/bilibili.mjs ./
COPY frontend ./frontend

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

CMD ["node", "server.js"]
