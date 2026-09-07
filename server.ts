import { createServer } from "node:https";
import { readFileSync } from "node:fs";
import next from "next";

const port = Number(process.env.PORT ?? 3443);
const dev = process.env.NODE_ENV !== "production";
const app = next({ dev });
const handle = app.getRequestHandler();

const httpsOptions = {
  key: readFileSync(process.env.TLS_KEY_PATH ?? "./certs/key.pem"),
  cert: readFileSync(process.env.TLS_CERT_PATH ?? "./certs/cert.pem"),
};

app.prepare().then(() => {
  createServer(httpsOptions, (req, res) => {
    handle(req, res);
  }).listen(port, () => {
    console.log(`Ready on https://localhost:${port}`);
  });
});
