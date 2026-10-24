# Benchmark

Chromium 154.0.8037.99, real IndexedDB. 5 rounds, milliseconds (lower is better).
Current @ f791bed; 2026-10-12T16:59:43.097Z.

## Median

| Operation | current | current-indexed | dexie | dexie-cloud | current ÷ current-indexed | current ÷ dexie | current ÷ dexie-cloud |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| insert 5000 in one transaction | 632 | 739 | 307 | 615 | 0.85× | 2.06× | 1.03× |
| insert 500, one transaction each | 191 | 212 | 69.5 | 112 | 0.90× | 2.74× | 1.70× |
| get 500 by id | 48.2 | 48.0 | 34.4 | 36.9 | 1.00× | 1.40× | 1.31× |
| query all (5500) | 40.9 | 36.9 | 18.9 | 20.3 | 1.11× | 2.16× | 2.01× |
| query filter done=true | 36.7 | 52.5 | 35.9 | 39.6 | 0.70× | 1.02× | 0.93× |
| first page of 50, filtered | 0.9 | 2.5 | 1.4 | 1.3 | 0.36× | 0.64× | 0.69× |
| update 500, one transaction each | 205 | 193 | 145 | 180 | 1.06× | 1.42× | 1.14× |
| update 5000 in one transaction | 481 | 627 | 771 | 1131 | 0.77× | 0.62× | 0.43× |
| delete 500, one transaction each | 198 | 230 | 75.5 | 116 | 0.86× | 2.62× | 1.71× |
| delete 5000 in one transaction | 687 | 854 | 356 | 692 | 0.80× | 1.93× | 0.99× |

## Fastest round

| Operation | current | current-indexed | dexie | dexie-cloud | current ÷ current-indexed | current ÷ dexie | current ÷ dexie-cloud |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| insert 5000 in one transaction | 611 | 723 | 305 | 610 | 0.85× | 2.00× | 1.00× |
| insert 500, one transaction each | 186 | 196 | 68.1 | 109 | 0.95× | 2.73× | 1.71× |
| get 500 by id | 46.8 | 46.6 | 33.8 | 35.2 | 1.00× | 1.38× | 1.33× |
| query all (5500) | 37.7 | 36.3 | 18.7 | 19.7 | 1.04× | 2.02× | 1.91× |
| query filter done=true | 36.3 | 51.6 | 35.5 | 37.8 | 0.70× | 1.02× | 0.96× |
| first page of 50, filtered | 0.8 | 2.4 | 1.2 | 1.3 | 0.33× | 0.67× | 0.62× |
| update 500, one transaction each | 182 | 181 | 132 | 179 | 1.00× | 1.37× | 1.02× |
| update 5000 in one transaction | 471 | 607 | 747 | 1110 | 0.78× | 0.63× | 0.42× |
| delete 500, one transaction each | 194 | 214 | 74.2 | 110 | 0.91× | 2.62× | 1.76× |
| delete 5000 in one transaction | 661 | 839 | 339 | 680 | 0.79× | 1.95× | 0.97× |
