# Collects what the judge needs of MySQL into /out (runs in the official image while building).
set -euo pipefail
mkdir -p /out/bin /out/lib /out/share
cp /usr/sbin/mysqld /out/bin/
# The C library itself comes from the image that runs it.
ldd /usr/sbin/mysqld | awk '$3 ~ /^\// { print $3 }' | grep -Ev '/(libc|libm|libdl|librt|libpthread|libresolv)\.so' | xargs -I{} cp -L {} /out/lib/
cp -r /usr/lib64/mysql/private/icudt* /out/lib/
share=$(dirname "$(find /usr/share -maxdepth 2 -name charsets -path '*mysql*' | head -1)")
cp -r "$share/english" "$share/charsets" /out/share/
# `answer` runs what learners write: everything within its own database, nothing outside it.
cat > /tmp/init.sql <<'SQL'
CREATE USER 'answer'@'localhost' IDENTIFIED WITH caching_sha2_password BY '';
GRANT ALL ON `answer`.* TO 'answer'@'localhost';
SHUTDOWN;
SQL
settings="--no-defaults --user=mysql --datadir=/out/data --innodb-redo-log-capacity=8M --innodb-doublewrite=OFF --innodb-data-file-path=ibdata1:12M:autoextend --mysqlx=OFF --disable-log-bin --skip-networking --socket=/tmp/build.sock --pid-file=/tmp/build.pid"
mkdir /out/data && chown mysql:mysql /out/data
mysqld $settings --initialize-insecure
mysqld $settings --init-file=/tmp/init.sql
rm -f /out/data/*.pem /out/data/auto.cnf
chmod -R a+rX /out
