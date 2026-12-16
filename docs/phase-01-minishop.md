# Phase 1 — Reproducing stale prices

Run `docker compose up -d` from the repository root. Once MongoDB has a primary
and Redis is ready, run `npm test`. The MiniShop suite uses the local ports
27017 and 6379, a separate minishop_test database and unique product IDs.
It removes the test products and keys after each case.

Each case changes the price from 100 to 120. MongoDB must end at 120.

| Mode | What happens | Next GET |
| --- | --- | --- |
| Default | PATCH deletes the cached copy | 120 from MongoDB |
| CHAOS_SKIP_INVALIDATION=true | PATCH bypasses deletion | 100 from Redis |
| CHAOS_DROP_RATE=1 | Every deletion is dropped | 100 from Redis |
| CHAOS_REFILL_DELAY_MS=1000 | A GET reads 100, PATCH writes 120 and deletes the key, then the GET caches 100 | 100 from Redis |

For a manual demo, set one flag in examples/minishop/.env and restart
MiniShop with `npm start -w @cachelens/minishop`. Use 0.05 for a 5% drop
probability. The automated test uses 1 to guarantee a failure every time.
For skip and drop, GET an existing product before PATCH. For the delayed
refill, start a GET on a cold key and PATCH during the delay.
Use the same /products/:id for all requests. Read the GET source and price
and compare them with the PATCH response. Cached entries expire after 60 seconds.
Restore the defaults and restart after the demo.

Next, Phase 2 adds a per-document version so CacheLens can distinguish
the old cached value from the newer database write.
