FROM node:22.15-alpine

ENV NODE_ENV=production

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src

EXPOSE 3000

CMD ["node", "--import", "./src/infra/observabilidad/otel-registro.mjs", "src/servidor.js"]
