FROM node:24-bookworm-slim AS web
WORKDIR /console
COPY web/package*.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY benchmarks/local-100-*.json benchmarks/cached-30.json benchmarks/modal-ramp.json benchmarks/gemini-20.json /benchmarks/
COPY web .
RUN npm run build

FROM python:3.12-slim
COPY --from=web /usr/local/bin/node /usr/local/bin/node
WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd -m relay && mkdir -p .relay && chown relay .relay
COPY relay relay
COPY --from=web /console/dist web/dist
USER relay
ENV PYTHONDONTWRITEBYTECODE=1
CMD ["python","-m","uvicorn","relay.api:app","--host","0.0.0.0","--port","8787","--no-access-log"]
