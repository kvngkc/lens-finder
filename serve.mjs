// Runs the three built sites on this machine, each on its own address (sites.json).
import { spawn } from "node:child_process";
const script = new URL("vendor/agentify-website/scripts/serve_site.mjs", import.meta.url).pathname;
const site = (name, ...options) => spawn(process.execPath, [script, new URL(`dist/${name}`, import.meta.url).pathname, ...options], { stdio: "inherit" });
const servers = [site("lens-finder", "--port", "8080", "--open-as", "127.0.0.1"), site("mcdaves", "--port", "8081", "--open-as", "localhost"), site("sample-lab", "--port", "8083", "--open-as", "localhost")];
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { servers.forEach((server) => server.kill()); process.exit(0); });
