# MySQL for SQL questions: the server of the official image, its libraries, and a data folder made
# once here, so a container only has to copy it. Settings are in worker.py (MYSQL_SETTINGS).
ARG MYSQL_IMAGE=mysql:8.4
FROM ${MYSQL_IMAGE} AS mysql
COPY mysql.sh /mysql.sh
RUN bash /mysql.sh

FROM debian:bookworm-slim

# Build once while online, then export/import the image for air-gapped installations.
# Override the host BEFORE the first apt request, including the CA bootstrap.
# Keep Debian archive signature verification enabled even for the HTTP bootstrap.
ARG DEBIAN_MIRROR=deb.debian.org
RUN case "$DEBIAN_MIRROR" in ''|*[!a-zA-Z0-9.-]*) echo 'DEBIAN_MIRROR must be a hostname' >&2; exit 1;; esac \
    && sed -i "s|http://deb.debian.org|http://${DEBIAN_MIRROR}|g" /etc/apt/sources.list.d/debian.sources \
    && printf 'Acquire::Retries "3";\nAcquire::http::Timeout "30";\nAcquire::https::Timeout "30";\nAPT::Update::Error-Mode "any";\n' > /etc/apt/apt.conf.d/80judge-network \
    && apt-get update && apt-get install -y --no-install-recommends ca-certificates \
    && sed -i "s|http://${DEBIAN_MIRROR}|https://${DEBIAN_MIRROR}|g" /etc/apt/sources.list.d/debian.sources

# A failed toolchain download can reuse the completed CA bootstrap layer.
RUN apt-get update && apt-get install -y --no-install-recommends \
    openjdk-17-jdk-headless gcc g++ python3 nodejs node-typescript node-types-node \
    golang-go rustc python3-pymysql ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && rm /etc/apt/apt.conf.d/80judge-network \
    && mkdir -p /opt/judge /work \
    && chmod 755 /opt/judge /work
COPY --from=mysql --chown=0:0 /out /opt/mysql
COPY worker.py /opt/judge/worker.py
ENV HOME=/work TMPDIR=/tmp GOPATH=/work/go GOCACHE=/work/go-cache GOTOOLCHAIN=local GOMAXPROCS=1
WORKDIR /work
USER 10001:10001
ENTRYPOINT ["python3", "-I", "/opt/judge/worker.py"]
