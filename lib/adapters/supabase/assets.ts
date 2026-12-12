/**
 * Adapter Supabase (SERVER) untuk Aset (+ garansi + jadwal perawatan). Hapus = arsip.
 * Tanggal kosong di domain ("") <-> NULL di database; nominal rupiah bulat (bigint, aman <= 2^53-1).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Asset } from "../../domain/types";
import type { Repositories } from "../../repositories";
import { archiveRow, assertDate, assertRupiah, assertText, asStr, fetchAll, insertIdempotent, toSafeInt, updateRow, type Row } from "./db";

const orZero = (v: unknown, f: string): number => (v === null || v === undefined ? 0 : toSafeInt(v, f));

function assetOf(r: Row): Asset {
  return {
    id: asStr(r.id), name: asStr(r.name), boughtOn: asStr(r.bought_on), price: orZero(r.price, "assets.price"),
    warrantyUntil: asStr(r.warranty_until), nextServiceDate: asStr(r.next_service_date), nextServiceTitle: asStr(r.next_service_title),
    estimatedValue: orZero(r.estimated_value, "assets.estimated_value"),
  };
}
const MAX = 1_000_000_000_000;

export function createSupabaseAssets(db: SupabaseClient): Pick<Repositories, "assets"> {
  return {
    assets: {
      async list() {
        const rows = await fetchAll<Row>((a, b) => db.from("assets").select("*").is("archived_at", null).order("created_at").order("id").range(a, b), "assets.list");
        return rows.map(assetOf);
      },
      async create(input) {
        const row: Row = {
          name: assertText(input.name, "Asset name", { min: 1, max: 160 }),
          bought_on: assertDate(input.boughtOn, "Purchase date", { allowEmpty: true }),
          price: assertRupiah(input.price, "Price", { min: 0, max: MAX }),
          warranty_until: assertDate(input.warrantyUntil, "Warranty date", { allowEmpty: true }),
          next_service_date: assertDate(input.nextServiceDate, "Next service date", { allowEmpty: true }),
          next_service_title: assertText(input.nextServiceTitle ?? "", "Service title", { max: 160 }),
          estimated_value: assertRupiah(input.estimatedValue, "Estimated value", { min: 0, max: MAX }),
        };
        return assetOf(await insertIdempotent(db, "assets", row, input.opId, (ex) => ex.name === row.name && ex.bought_on === row.bought_on));
      },
      async update(id, patch) {
        const set: Row = {};
        if (patch.name !== undefined) set.name = assertText(patch.name, "Asset name", { min: 1, max: 160 });
        if (patch.boughtOn !== undefined) set.bought_on = assertDate(patch.boughtOn, "Purchase date", { allowEmpty: true });
        if (patch.price !== undefined) set.price = assertRupiah(patch.price, "Price", { min: 0, max: MAX });
        if (patch.warrantyUntil !== undefined) set.warranty_until = assertDate(patch.warrantyUntil, "Warranty date", { allowEmpty: true });
        if (patch.nextServiceDate !== undefined) set.next_service_date = assertDate(patch.nextServiceDate, "Next service date", { allowEmpty: true });
        if (patch.nextServiceTitle !== undefined) set.next_service_title = assertText(patch.nextServiceTitle, "Service title", { max: 160 });
        if (patch.estimatedValue !== undefined) set.estimated_value = assertRupiah(patch.estimatedValue, "Estimated value", { min: 0, max: MAX });
        return assetOf(await updateRow(db, "assets", id, set, "Asset"));
      },
      async remove(id) {
        await archiveRow(db, "assets", id);
      },
    },
  };
}
