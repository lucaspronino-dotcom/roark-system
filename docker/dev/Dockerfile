FROM node:24-bookworm AS workspace

WORKDIR /app

COPY package*.json ./
COPY apps/api/package*.json ./apps/api/
COPY apps/web/package*.json ./apps/web/

FROM workspace AS web
RUN npm ci -w @roark/web --no-audit && npm cache clean --force
EXPOSE 5173
CMD ["npm", "run", "dev:host", "-w", "@roark/web"]

FROM workspace AS api
RUN npm ci

COPY . .
RUN npm run db:generate -w @roark/api

EXPOSE 3000 5173

CMD ["npm", "run", "dev:web"]
