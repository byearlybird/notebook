# Built from the root of the repository: docker build --file apps/notebook/Dockerfile .
FROM oven/bun:1.5.0-slim
WORKDIR /app
COPY . .
# The only install script sets up git hooks, and the image has no git
RUN bun ci --ignore-scripts
RUN bun run build
ENV NODE_ENV=production
CMD ["bun", "apps/notebook/server/index.ts"]
