FROM oven/bun:1.5.0-slim
WORKDIR /app
COPY . .
# The only install script sets up git hooks, and the image has no git
RUN bun ci --ignore-scripts
RUN bun run build
ENV NODE_ENV=production
CMD ["bun", "server/index.ts"]
