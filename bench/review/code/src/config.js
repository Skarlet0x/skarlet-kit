// All durations are in seconds unless the name says otherwise.
export const config = {
  rateCacheTtl: 300,
  lockTtl: 60,
  httpTimeoutMs: 10_000,
  pageSize: 200,
  webhookSecret: process.env.WEBHOOK_SECRET ?? '',
  quietHours: { from: 21, to: 8 },
};
