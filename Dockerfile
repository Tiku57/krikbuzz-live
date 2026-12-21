FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts && mkdir -p /data && chown node:node /data
COPY public ./public
COPY src ./src
ENV NODE_ENV=production PORT=3000 DB_PATH=/data/krikbuzz.sqlite
USER node
EXPOSE 3000
CMD ["node","src/server.js"]
