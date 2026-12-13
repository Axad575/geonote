FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
# embedded-postgres (локальная база для разработки) в образе не нужен
RUN npm ci --omit=dev --omit=optional && npm cache clean --force
COPY src ./src
COPY migrations ./migrations
COPY scripts ./scripts
USER node
EXPOSE 4000
CMD ["node", "src/index.js"]
