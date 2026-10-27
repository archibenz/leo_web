-- A source-side generation belongs to the Site database, not the publisher process.
CREATE SEQUENCE site_catalog_generation AS bigint START WITH 1;

-- Every publisher takes this row lock before allocating a generation and
-- reading the catalog. The row is never removed or reset during normal use.
CREATE TABLE site_catalog_publisher_lock (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton)
);
INSERT INTO site_catalog_publisher_lock (singleton) VALUES (true);
