import { gzipSync, gunzipSync } from "node:zlib";
import { sha256Hex } from "../canonical";
import type { Manifest } from "./manifest";
import type { Row } from "../types";

/** Isi berkas pemulihan: satu JSON (manifest + satu array per tabel), dikompres gzip. */
export interface BundleJson { manifest: Manifest; tables: Record<string, Row[]> }

export interface BundleFile { bytes: Buffer; sha256: string }

export function makeBundle(manifest: Manifest, tables: Record<string, Row[]>): BundleFile {
  const bytes = gzipSync(Buffer.from(JSON.stringify({ manifest, tables } satisfies BundleJson), "utf8"), { level: 9 });
  return { bytes, sha256: sha256Hex(bytes) };
}

export function parseBundle(bytes: Uint8Array): BundleJson {
  const json = JSON.parse(gunzipSync(bytes).toString("utf8")) as BundleJson;
  if (!json || typeof json !== "object" || !json.manifest || !json.tables) throw new Error("Berkas backup bukan format LIFLOO.");
  return json;
}

/** Berkas manifest pendamping (dibaca cepat tanpa membuka bundel): manifest + identitas berkas bundel. */
export function makeSidecar(manifest: Manifest, bundleName: string, bundle: BundleFile): Buffer {
  return Buffer.from(JSON.stringify({ ...manifest, bundle: { name: bundleName, bytes: bundle.bytes.length, sha256: bundle.sha256 } }, null, 2), "utf8");
}
