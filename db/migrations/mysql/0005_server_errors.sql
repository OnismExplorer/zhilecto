-- Mirrors db/migrations/postgres/0027_server_errors.sql.
CREATE TABLE IF NOT EXISTS `server_errors` (
  `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `kind` VARCHAR(10) NOT NULL,
  `digest` VARCHAR(64),
  `message` VARCHAR(2000) NOT NULL,
  `detail` MEDIUMTEXT,
  `path` VARCHAR(2000),
  `method` VARCHAR(10),
  `route` VARCHAR(300),
  `occurred_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  KEY `server_errors_occurred_idx` (`occurred_at`),
  KEY `server_errors_digest_idx` (`digest`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
