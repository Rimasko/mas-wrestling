# Сборка из каталога server: docker build -t mas-server .
FROM golang:1.26-bookworm AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/mas-server .

# Debian, а не Alpine: библиотека Turso под musl не проверялась.
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
RUN useradd --system --uid 10001 mas && mkdir /data /srv/web && chown mas /data
COPY --from=build /out/mas-server /usr/local/bin/mas-server
USER mas
# TURSO_GO_CACHE_DIR: туда драйвер распаковывает свою нативную библиотеку.
ENV MAS_ADDR=0.0.0.0:8787 MAS_DB=/data/mas.db MAS_BACKUP_DIR=/data/backups MAS_STATIC=/srv/web TURSO_GO_CACHE_DIR=/data/cache
VOLUME /data
EXPOSE 8787
ENTRYPOINT ["mas-server"]
