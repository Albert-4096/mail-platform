// Receives every message for our Cloudflare-routed domains: forwards copies to the
// normal inboxes, then hands the raw message to the mail app. Runs once per recipient.
export default {
  async email(message, env) {
    const [local, domain] = message.to.toLowerCase().split("@");
    // { "ale@example.com": ["inbox"], "*@example.com": ["inbox"] }
    const forwards = JSON.parse(env.FORWARDS);
    const destinations =
      forwards[`${local.split("+")[0]}@${domain}`] ?? forwards[`*@${domain}`] ?? [];

    const raw = await new Response(message.raw).arrayBuffer();
    const results = await Promise.allSettled([
      ...destinations.map((to) => message.forward(to)),
      deliverToApp(message, raw, env),
    ]);
    for (const r of results) if (r.status === "rejected") console.error(String(r.reason));

    // Nothing arrived anywhere: fail, so the sending server retries later.
    if (results.every((r) => r.status === "rejected")) throw new Error("no copy delivered");
  },
};

async function deliverToApp(message, raw, env) {
  const response = await fetch(env.INBOUND_URL, {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.INBOUND_SECRET}`,
      "content-type": "message/rfc822",
      "x-envelope-to": message.to,
      "x-envelope-from": message.from,
    },
    body: raw,
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`app answered ${response.status}`);
}
