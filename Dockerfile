# XCROW single-container deployment: Go + PHP + Rails + C++ + React SPA.
FROM ruby:3.4-slim-bookworm

ENV DEBIAN_FRONTEND=noninteractive \
    LANG=C.UTF-8 \
    APP_HOME=/app \
    BUNDLE_PATH=/app/vendor/bundle \
    GEM_HOME=/usr/local/bundle

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl gnupg xz-utils build-essential libsqlite3-dev \
      pkg-config libyaml-dev zlib1g-dev \
    && curl -fsSL https://packages.sury.org/php/apt.gpg | gpg --dearmor -o /usr/share/keyrings/sury-php.gpg \
    && echo 'deb [signed-by=/usr/share/keyrings/sury-php.gpg] https://packages.sury.org/php/ bookworm main' > /etc/apt/sources.list.d/sury-php.list \
    && apt-get update && apt-get install -y --no-install-recommends \
      php8.4-cli php8.4-bcmath php8.4-curl php8.4-mbstring php8.4-xml \
    && rm -rf /var/lib/apt/lists/*

# Go 1.24 toolchain
RUN curl -fsSL https://go.dev/dl/go1.24.5.linux-amd64.tar.gz -o /tmp/go.tar.gz \
    && tar -C /usr/local -xzf /tmp/go.tar.gz \
    && rm /tmp/go.tar.gz

# Node 22 toolchain (build React frontend)
RUN curl -fsSL https://nodejs.org/dist/v22.14.0/node-v22.14.0-linux-x64.tar.xz -o /tmp/node.tar.xz \
    && tar -C /usr/local -xJf /tmp/node.tar.xz --strip-components=1 \
    && rm /tmp/node.tar.xz

ENV PATH="/usr/local/go/bin:${PATH}"

WORKDIR ${APP_HOME}

COPY backend/admin-rails/Gemfile backend/admin-rails/Gemfile.lock ${APP_HOME}/backend/admin-rails/
RUN cd ${APP_HOME}/backend/admin-rails && bundle install --jobs 4 --retry 3

COPY . ${APP_HOME}

# Build all four backends and the React production bundle
RUN cd ${APP_HOME}/backend/core-go && go build -trimpath -o /usr/local/bin/xcrow-core . \
    && go vet ./...
RUN g++ -std=c++17 -O2 -pthread -o /usr/local/bin/xcrow-risk ${APP_HOME}/backend/risk-engine-cpp/main.cpp
RUN cd ${APP_HOME}/frontend && npm ci --no-audit --no-fund && npm run build

RUN chmod +x ${APP_HOME}/scripts/entrypoint.sh

ENV RAILS_ENV=production \
    RAILS_LOG_TO_STDOUT=true \
    XCROW_CORE_PORT=8081 \
    XCROW_BIND=0.0.0.0 \
    XCROW_CORE_URL=http://127.0.0.1:8081 \
    XCROW_LEDGER_URL=http://127.0.0.1:8082 \
    XCROW_ADMIN_URL=http://127.0.0.1:8083 \
    XCROW_RISK_URL=http://127.0.0.1:8084 \
    XCROW_STATIC_DIR=/app/frontend/dist \
    XCROW_SHARED_DIR=/app/shared

EXPOSE 8081
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS -H "X-Internal-Key: ${XCROW_INTERNAL_KEY:-xcrow-dev-internal-key}" http://127.0.0.1:8081/api/health || exit 1

CMD ["/app/scripts/entrypoint.sh"]
