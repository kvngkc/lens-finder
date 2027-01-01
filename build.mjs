// Puts each site together in dist/<site>: its own files, the shared code, and the
// organisers' runtime. Usage: node build.mjs <site|all> <local|live>
// "local" links the sites on this machine, "live" on their public addresses (sites.json).
import { execFileSync } from "node:child_process";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.join(ROOT, "vendor/agentify-website");
const sites = JSON.parse(await readFile(path.join(ROOT, "sites.json"), "utf8"));
const [which = "all", target = "local"] = process.argv.slice(2);
if (which !== "all" && !sites[which]) throw new Error(`No site called ${which}.`);
if (!["local", "live"].includes(target)) throw new Error("The target is local or live.");

const ADDRESSES = { FINDER: sites["lens-finder"][target], MCDAVES: sites.mcdaves[target], LAB: sites["sample-lab"][target] };
const fill = (text, values) => text.replace(/\{\{([A-Z_]+)\}\}/g, (all, key) => {
  if (values[key] === undefined) throw new Error(`Nothing to put in ${all}.`);
  return values[key];
});

async function fillFolder(folder, values) {
  for (const entry of await readdir(folder, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile() || !/\.(js|html|css|json)$/.test(entry.name)) continue;
    const file = path.join(entry.parentPath, entry.name);
    const text = await readFile(file, "utf8");
    if (text.includes("{{")) await writeFile(file, fill(text, values));
  }
}

async function build(name) {
  const source = path.join(ROOT, "sites", name);
  const out = path.join(ROOT, "dist", name);
  const seller = name !== "lens-finder";
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const skip = (file) => !/network\.(json|hocon)$/.test(file);
  if (seller) await cp(path.join(ROOT, "seller"), out, { recursive: true, filter: skip });
  await cp(source, out, { recursive: true, filter: skip });
  await cp(path.join(ROOT, "core"), path.join(out, "core"), { recursive: true });
  // Lens Finder checks powers in the page with the very tables the sellers publish.
  if (!seller) for (const id of ["mcdaves", "sample-lab"]) await cp(path.join(ROOT, "sites", id, "range.js"), path.join(out, "ranges", `${id}.js`));
  const font = name === "mcdaves" ? "archivo" : "atkinson";
  for (const file of [`${font}.woff2`, `${font}-OFL.txt`]) await cp(path.join(ROOT, "fonts", file), path.join(out, "fonts", file));

  const details = JSON.parse(await readFile(path.join(source, "network.json"), "utf8"));
  const { network } = sites[name];
  const hocon = await readFile(path.join(seller ? path.join(ROOT, "seller") : source, "network.hocon"), "utf8");
  const values = { ...ADDRESSES, NETWORK: network, ...details };
  if (details.QUERIES) values.QUERIES = JSON.stringify(details.QUERIES);
  if (!seller) {
    values.DESCRIPTION = /"description": "([^"]+)"/.exec(hocon)[1];
    values.QUERIES = /"sample_queries": (\[[\s\S]*?\])/.exec(hocon)[1];
  }
  values.PEERS = JSON.stringify(seller ? [] : [ADDRESSES.MCDAVES, ADDRESSES.LAB]);
  values.PEER_NOTE = seller ? "Local agents and page-local actions only." : "Calls only the two seller sites in allowed_peers, after the visitor agrees, plus page-local actions.";
  values.ACTIONS = JSON.stringify(seller
    ? ["get_shop", "check_order"]
    : ["get_prescription", "fill_prescription", "set_needs", "check_numbers", "draft_request", "get_seller_question"]);

  await fillFolder(out, values);
  // The runtime is copied last and never changed.
  await cp(path.join(SKILL, "runtime"), path.join(out, "runtime"), { recursive: true });
  await writeFile(path.join(out, `${network}.hocon`), fill(hocon, values));
  const manifest = JSON.parse(fill(await readFile(path.join(ROOT, "templates/manifest.json"), "utf8"), values));
  await writeFile(path.join(out, "agent-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  await writeFile(path.join(out, "links.json"), `${JSON.stringify({ version: 1, networks: { [network]: {} } }, null, 2)}\n`);
  for (const extra of [[], ["--check"]]) {
    const words = execFileSync(process.execPath, [path.join(SKILL, "scripts/build_network.mjs"), path.join(out, `${network}.hocon`), "--manifest", path.join(out, "agent-manifest.json"), ...extra], { encoding: "utf8" });
    if (extra.length) console.log(`${name}: ${words.trim()}`);
  }
}

for (const name of which === "all" ? Object.keys(sites) : [which]) await build(name);
