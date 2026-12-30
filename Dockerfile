# Single Dockerfile for the /games stack.
#
# Targets:
# - games-backend: unified WebSocket backend for all games
# - gateway: Caddy serving /games/* and reverse-proxying /games/*/ws

########################
# Unified WebSocket backend (all games)
########################
FROM node:20-slim AS games-backend

WORKDIR /app
RUN apt-get update && apt-get install -y gnugo stockfish && rm -rf /var/lib/apt/lists/*
COPY apps/ws/package.json ./
RUN npm install --no-audit --no-fund

COPY apps/ws/ ./

EXPOSE 8080
CMD ["npm", "start"]


########################
# Snake client build
########################
FROM node:20-slim AS snake-client-build

WORKDIR /repo

# Shared local package dependency used by both clients
COPY packages/touch-controls/ ./packages/touch-controls/

# Install deps (cache-friendly)
COPY snake/client/package*.json ./snake/client/
RUN cd snake/client && npm install --no-audit --no-fund

# App source
COPY snake/client/ ./snake/client/

# Host snake under /games/snake/
ENV VITE_BASE=/games/snake/
RUN cd snake/client && npm run build


########################
# Maze client build
########################
FROM node:20-slim AS maze-client-build

WORKDIR /repo

# Shared local package dependency used by both clients
COPY packages/touch-controls/ ./packages/touch-controls/

# Install deps (cache-friendly)
COPY maze/client/package*.json ./maze/client/
RUN cd maze/client && npm install --no-audit --no-fund

# App source
COPY maze/client/ ./maze/client/

# Host maze under /games/maze/
ENV VITE_BASE=/games/maze/
RUN cd maze/client && npm run build


########################
# Comet client build
########################
FROM node:20-slim AS comet-client-build

WORKDIR /repo

# Shared local package dependency used by clients
COPY packages/touch-controls/ ./packages/touch-controls/

# Install deps (cache-friendly)
COPY comet/client/package*.json ./comet/client/
RUN cd comet/client && npm install --no-audit --no-fund

# App source
COPY comet/client/ ./comet/client/

# Host comet under /games/comet/
ENV VITE_BASE=/games/comet/
RUN cd comet/client && npm run build


########################
# Archimedes client build
########################
FROM node:20-slim AS archimedes-client-build

WORKDIR /repo

# Shared local package dependency used by clients
COPY packages/touch-controls/ ./packages/touch-controls/

# Install deps (cache-friendly)
COPY archimedes/client/package*.json ./archimedes/client/
RUN cd archimedes/client && npm install --no-audit --no-fund

# App source
COPY archimedes/client/ ./archimedes/client/

# Host archimedes under /games/archimedes/
ENV VITE_BASE=/games/archimedes/
RUN cd archimedes/client && npm run build


########################
# Wallmover client build
########################
FROM node:20-slim AS wallmover-client-build

WORKDIR /repo

# Shared local package dependency used by clients
COPY packages/touch-controls/ ./packages/touch-controls/

# Install deps (cache-friendly)
COPY wallmover/client/package*.json ./wallmover/client/
RUN cd wallmover/client && npm install --no-audit --no-fund

# App source
COPY wallmover/client/ ./wallmover/client/

# Host wallmover under /games/wallmover/
ENV VITE_BASE=/games/wallmover/
RUN cd wallmover/client && npm run build


########################
# Fling client build
########################
FROM node:20-slim AS fling-client-build

WORKDIR /repo

# Shared local package dependency used by clients
COPY packages/touch-controls/ ./packages/touch-controls/

# Install deps (cache-friendly)
COPY fling/client/package*.json ./fling/client/
RUN cd fling/client && npm install --no-audit --no-fund

# App source
COPY fling/client/ ./fling/client/

# Host fling under /games/fling/
ENV VITE_BASE=/games/fling/
RUN cd fling/client && npm run build


########################
# Typing client build
########################
FROM node:20-slim AS typing-client-build

WORKDIR /repo

# Install deps (cache-friendly)
COPY typing/client/package*.json ./typing/client/
RUN cd typing/client && npm install --no-audit --no-fund

# App source
COPY typing/client/ ./typing/client/

# Host typing under /games/typing/
ENV VITE_BASE=/games/typing/
RUN cd typing/client && npm run build


########################
# Piano client build
########################
FROM node:20-slim AS piano-client-build

WORKDIR /repo

# Install deps (cache-friendly)
COPY piano/client/package*.json ./piano/client/
RUN cd piano/client && npm install --no-audit --no-fund

# App source
COPY piano/client/ ./piano/client/

# Host piano under /games/piano/
ENV VITE_BASE=/games/piano/
RUN cd piano/client && npm run build


########################
# Game Room client build
########################
FROM node:20-slim AS gameroom-client-build

WORKDIR /repo

# Install deps (cache-friendly)
COPY gameroom/client/package*.json ./gameroom/client/
RUN cd gameroom/client && npm install --no-audit --no-fund

# App source
COPY gameroom/client/ ./gameroom/client/

# Host gameroom under /games/gameroom/
ENV VITE_BASE=/games/gameroom/
RUN cd gameroom/client && npm run build


########################
# Alphabet client build
########################
FROM node:20-slim AS alphabet-client-build

WORKDIR /repo

# Install deps (cache-friendly)
COPY alphabet/client/package*.json ./alphabet/client/
RUN cd alphabet/client && npm install --no-audit --no-fund

# App source
COPY alphabet/client/ ./alphabet/client/

# Host alphabet under /games/alphabet/
ENV VITE_BASE=/games/alphabet/
RUN cd alphabet/client && npm run build


########################
# Pacfriends client build
########################
FROM node:20-slim AS pacfriends-client-build

WORKDIR /repo

# Touch controls package (local dep)
COPY packages/touch-controls/ ./packages/touch-controls/

# Install deps (cache-friendly)
COPY pacfriends/client/package*.json ./pacfriends/client/
RUN cd pacfriends/client && npm install --no-audit --no-fund

# App source
COPY pacfriends/client/ ./pacfriends/client/

# Host pacfriends under /games/pacfriends/
ENV VITE_BASE=/games/pacfriends/
RUN cd pacfriends/client && npm run build


########################
# Submarine client build
########################
FROM node:20-slim AS submarine-client-build

WORKDIR /repo

# Shared local package dependency used by clients
COPY packages/touch-controls/ ./packages/touch-controls/

# Install deps (cache-friendly)
COPY submarine/client/package*.json ./submarine/client/
RUN cd submarine/client && npm install --no-audit --no-fund

# App source
COPY submarine/client/ ./submarine/client/

# Host submarine under /games/submarine/
ENV VITE_BASE=/games/submarine/
RUN cd submarine/client && npm run build


########################
# Race client build
########################
FROM node:20-slim AS race-client-build

WORKDIR /repo

# Shared local package dependency used by clients
COPY packages/touch-controls/ ./packages/touch-controls/

# Install deps (cache-friendly)
COPY race/client/package*.json ./race/client/
RUN cd race/client && npm install --no-audit --no-fund

# App source
COPY race/client/ ./race/client/

# Host race under /games/race/
ENV VITE_BASE=/games/race/
RUN cd race/client && npm run build


########################
# Gateway (Caddy) image
########################
FROM caddy:2-alpine AS gateway

WORKDIR /srv

# Landing page and other static assets
COPY infra/site/ /srv/

# Snake client build output lives at /games/snake/
RUN mkdir -p /srv/games/snake
COPY --from=snake-client-build /repo/snake/client/dist/ /srv/games/snake/

# Maze client build output lives at /games/maze/
RUN mkdir -p /srv/games/maze
COPY --from=maze-client-build /repo/maze/client/dist/ /srv/games/maze/

# Comet client build output lives at /games/comet/
RUN mkdir -p /srv/games/comet
COPY --from=comet-client-build /repo/comet/client/dist/ /srv/games/comet/

# Archimedes client build output lives at /games/archimedes/
RUN mkdir -p /srv/games/archimedes
COPY --from=archimedes-client-build /repo/archimedes/client/dist/ /srv/games/archimedes/

# Wallmover client build output lives at /games/wallmover/
RUN mkdir -p /srv/games/wallmover
COPY --from=wallmover-client-build /repo/wallmover/client/dist/ /srv/games/wallmover/

# Fling client build output lives at /games/fling/
RUN mkdir -p /srv/games/fling
COPY --from=fling-client-build /repo/fling/client/dist/ /srv/games/fling/

# Typing client build output lives at /games/typing/
RUN mkdir -p /srv/games/typing
COPY --from=typing-client-build /repo/typing/client/dist/ /srv/games/typing/

# Piano client build output lives at /games/piano/
RUN mkdir -p /srv/games/piano
COPY --from=piano-client-build /repo/piano/client/dist/ /srv/games/piano/

# Go client build output lives at /games/go/ (legacy — served by go host)
# REMOVED: go/ renamed to gameroom/

# Game Room client build output lives at /games/gameroom/
RUN mkdir -p /srv/games/gameroom
COPY --from=gameroom-client-build /repo/gameroom/client/dist/ /srv/games/gameroom/

# Alphabet client build output lives at /games/alphabet/
RUN mkdir -p /srv/games/alphabet
COPY --from=alphabet-client-build /repo/alphabet/client/dist/ /srv/games/alphabet/

# Pacfriends client build output lives at /games/pacfriends/
RUN mkdir -p /srv/games/pacfriends
COPY --from=pacfriends-client-build /repo/pacfriends/client/dist/ /srv/games/pacfriends/

# Submarine client build output lives at /games/submarine/
RUN mkdir -p /srv/games/submarine
COPY --from=submarine-client-build /repo/submarine/client/dist/ /srv/games/submarine/

# Race client build output lives at /games/race/
RUN mkdir -p /srv/games/race
COPY --from=race-client-build /repo/race/client/dist/ /srv/games/race/

# Caddy config
COPY infra/caddy/Caddyfile /etc/caddy/Caddyfile
