// Preloaded into scripts/free-media.mjs by free-media.test.ts. Stands in for the
// network: a host named "stall" accepts a request and never answers, as
// Openverse did for 301 s and 602 s in two measured runs.
const real = AbortSignal.timeout.bind(AbortSignal);
AbortSignal.timeout = () => real(40);

let searches = 0;
globalThis.fetch = (url, init = {}) =>
  new Promise((resolve, reject) => {
    const { host } = new URL(url);
    console.error(`FETCH ${host}`);
    const stall = () => {
      // An unref'd timeout alone would let the process exit first.
      const alive = setInterval(() => {}, 1_000);
      init.signal?.addEventListener("abort", () => {
        clearInterval(alive);
        reject(init.signal.reason);
      });
    };
    if (host === "api.openverse.org") {
      searches++;
      if (process.env.STALL_SEARCHES && searches <= Number(process.env.STALL_SEARCHES)) return stall();
      const hit = (h) => ({ url: `https://${h}/a.jpg`, title: h, creator: "c", license: "by" });
      return resolve(Response.json({ results: [hit("stall-1"), hit("good"), hit("stall-2")] }));
    }
    if (host.startsWith("stall")) return stall();
    resolve(new Response(new Uint8Array(4096)));
  });
