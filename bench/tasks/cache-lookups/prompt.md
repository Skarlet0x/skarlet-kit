`getProduct` in `catalog.js` calls the slow catalog service on every request of our long-running API. Cache the results in memory for 60 seconds.
