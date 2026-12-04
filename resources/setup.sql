-- One-time setup in Unity Catalog (run in a Databricks SQL editor or notebook).
-- Replace ukpl_dev with your catalog name if different.
CREATE CATALOG IF NOT EXISTS ukpl_dev;
CREATE SCHEMA IF NOT EXISTS ukpl_dev.property
  COMMENT 'UK Property Lakehouse: HM Land Registry Price Paid Data';
CREATE VOLUME IF NOT EXISTS ukpl_dev.property.landing
  COMMENT 'Raw downloads from price-paid-data.publicdata.landregistry.gov.uk';
CREATE VOLUME IF NOT EXISTS ukpl_dev.property.web_export
  COMMENT 'Files the public website build downloads (written by ukpl-export)';
