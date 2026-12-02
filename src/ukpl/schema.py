"""Source schema for HM Land Registry Price Paid Data.

The CSV files have NO header row. Columns always arrive in this order
(https://www.gov.uk/about-the-price-paid-data).
"""

from pyspark.sql.types import StringType, StructField, StructType

# (source column name, snake_case name used from Silver onwards)
SOURCE_COLUMNS: list[tuple[str, str]] = [
    ("Transaction unique identifier", "transaction_id"),
    ("Price", "price"),
    ("Date of Transfer", "transfer_date"),
    ("Postcode", "postcode"),
    ("Property Type", "property_type"),
    ("Old/New", "old_new"),
    ("Duration", "duration"),
    ("PAON", "paon"),
    ("SAON", "saon"),
    ("Street", "street"),
    ("Locality", "locality"),
    ("Town/City", "town_city"),
    ("District", "district"),
    ("County", "county"),
    ("PPD Category Type", "ppd_category"),
    ("Record Status", "record_status"),
]

COLUMN_NAMES: list[str] = [snake for _, snake in SOURCE_COLUMNS]

# Bronze keeps every column as a string: a malformed value never fails the load.
# Typing and validation happen in Silver, where bad rows go to a rejects table.
RAW_SCHEMA = StructType([StructField(name, StringType(), True) for name in COLUMN_NAMES])

PROPERTY_TYPES = {
    "D": "Detached",
    "S": "Semi-detached",
    "T": "Terraced",
    "F": "Flat/Maisonette",
    "O": "Other",
}

DURATIONS = {"F": "Freehold", "L": "Leasehold", "U": "Unknown"}

RECORD_STATUSES = {"A": "Addition", "C": "Change", "D": "Delete"}

BASE_URL = "https://price-paid-data.publicdata.landregistry.gov.uk"
MONTHLY_UPDATE_URL = f"{BASE_URL}/pp-monthly-update-new-version.csv"


def yearly_url(year: int) -> str:
    return f"{BASE_URL}/pp-{year}.csv"
