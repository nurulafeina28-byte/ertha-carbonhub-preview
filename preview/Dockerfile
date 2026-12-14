# PREVIEW image: the real CarbonHub API and web app, with a mock sign-in service and sample data. Not for production.
FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/package.json web/package-lock.json web/
RUN cd web && npm ci --no-audit --no-fund
COPY . .
# Build-time settings for the web app: where the API is (same container) and the sign-in service URL the browser uses (CSP).
ENV API_URL=http://127.0.0.1:3001 SUPABASE_URL=http://localhost:54321
RUN cd web && npm run build
EXPOSE 3000 54321
CMD ["bash", "preview/start.sh"]
