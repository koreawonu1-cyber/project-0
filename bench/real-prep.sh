#!/bin/bash
# Builds the daily OHLC files bench/realwf.ts reads, from public GitHub
# repositories (raw third-party data is not committed here):
#   dja  : fja05680/dow-sp500-100-years DJA.csv (MeasuringWorth source)
#   sp500: fja05680/dow-sp500-100-years SP500.csv (Yahoo source)
#   wti, brent: datasets/oil-prices (EIA source, close only)
#   btc  : ff137/bitstamp-btcusd-minute-data — Bitstamp minutes
#          aggregated to UTC days. Rows through 2025-01-07 are derived
#          from "Zielak (mczielinski), Bitcoin Historical Data, Kaggle"
#          (CC BY-SA 4.0); see that repository's DATA_LICENSE.
# Usage: bash bench/real-prep.sh [srcdir=/tmp/ewreal-src] [outdir=/tmp/real]
set -euo pipefail
SRC=${1:-/tmp/ewreal-src}; OUT=${2:-/tmp/real}
mkdir -p "$SRC" "$OUT"
for r in fja05680/dow-sp500-100-years datasets/oil-prices ff137/bitstamp-btcusd-minute-data; do
  d="$SRC/$(basename $r)"; [ -d "$d" ] || git clone -q --depth 1 "https://github.com/$r" "$d"
done
# Yahoo-format: Date,High,Low,Open,Close,...
for p in "DJA dja" "SP500 sp500"; do set -- $p
  tail -n +2 "$SRC/dow-sp500-100-years/$1.csv" | awk -F, '$5!=""{print $1","$4","$2","$3","$5","($6==""?0:$6)}' > "$OUT/${2}_daily.csv"
done
for s in wti brent; do
  tail -n +2 "$SRC/oil-prices/data/$s-daily.csv" | awk -F, '$2!=""{print $1","$2","$2","$2","$2",0"}' > "$OUT/${s}_daily.csv"
done
B="$SRC/bitstamp-btcusd-minute-data/data"
{ zcat "$B"/historical/*.gz | tail -n +2; for f in "$B"/updates/*.csv; do tail -n +2 "$f"; done; } | awk -F, '
  { d=int($1/86400)*86400; if(d!=cd){ if(cd!="") print cd","o","h","l","c","v; cd=d;o=$2;h=$3;l=$4;c=$5;v=0 }
    if($3>h)h=$3; if($4<l)l=$4; c=$5; v+=$6 }
  END{ print cd","o","h","l","c","v }' | sort -t, -k1,1n -u > "$OUT/btc_daily.csv"
wc -l "$OUT"/*_daily.csv
