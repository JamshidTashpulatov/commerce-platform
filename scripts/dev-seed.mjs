// Small, idempotent seed for LOCAL development: a few products, variants and orders in different
// states, so staff screens show real badges, tables and empty/low-stock cases.
//
//   DATABASE_URL=postgresql://…@127.0.0.1:5432/commerce_dev STORE_ID=00000000-0000-4000-8000-000000000001 node scripts/dev-seed.mjs
//
// Refuses any database that is not on this machine. Fixed ids + ON CONFLICT DO NOTHING: safe to rerun.
import {createHash} from "node:crypto";
import pg from "pg";

const {DATABASE_URL, STORE_ID} = process.env;
if (!DATABASE_URL || !STORE_ID) throw new Error("DATABASE_URL and STORE_ID are required");
const host = new URL(DATABASE_URL).hostname;
if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(host)) throw new Error(`Refusing to seed non-local database host ${host}`);

const id = name => {
  const h = createHash("sha256").update("dev-seed-v1/" + name).digest("hex");
  return [h.slice(0, 8), h.slice(8, 12), "4" + h.slice(13, 16), "a" + h.slice(17, 20), h.slice(20, 32)].join("-");
};

// [name, category, published, [[storage, colour, price $, qty, active]]]
const products = [
  ["iPhone 16 Pro", "iPhone", true, [["256 GB", "Tabiiy titan", 1199, 4, true], ["512 GB", "Qora titan", 1399, 0, true], ["1 TB", "Oq titan", 1599, 1, true]]],
  ["iPhone 16", "iPhone", true, [["128 GB", "Ultramarin", 829, 6, true], ["256 GB", "Qora", 929, 2, true]]],
  ["iPhone 15", "iPhone", false, [["128 GB", "Pushti", 699, 0, false]]],
  ["MacBook Air 13 M3", "Mac", true, [["256 GB", "Yarim tun", 1099, 3, true], ["512 GB", "Kumush", 1299, 0, true]]],
  ["MacBook Pro 14 M4", "Mac", true, [["512 GB", "Kosmik qora", 1999, 1, true]]],
  ["iPad Air 11", "iPad", true, [["128 GB", "Ko‘k", 599, 5, true]]],
  ["AirPods Pro 2", "Aksessuarlar", true, [[null, "Oq", 249, 12, true]]],
  ["Apple Watch Series 10", "Watch", false, [[null, "Qora alyuminiy", 429, 0, true]]],
];

// [key, product index, variant index, request, sale, fulfillment, status, days ago]
const orders = [
  ["new-1", 0, 0, "new", "not_sold", "not_delivered", "pending", 0],
  ["new-2", 6, 0, "new", "not_sold", "not_delivered", "pending", 1],
  ["progress-1", 3, 0, "in_progress", "not_sold", "not_delivered", "pending", 2],
  ["sold-1", 1, 0, "in_progress", "sold", "in_transit", "pending", 4],
  ["done-1", 5, 0, "in_progress", "sold", "delivered", "completed", 9],
  ["cancel-1", 4, 0, "cancelled", "not_sold", "not_delivered", "cancelled", 12],
];

const client = new pg.Client({connectionString: DATABASE_URL});
await client.connect();
try {
  await client.query("BEGIN");
  const variantIds = [];
  for (const [name, category, published, variants] of products) {
    const pid = id("product/" + name);
    const storages = [...new Set(variants.map(v => v[0]).filter(Boolean))];
    const colours = [...new Set(variants.map(v => v[1]))];
    const groups = [
      ...(storages.length ? [{name: "Xotira", affectsPrice: storages.length > 1, values: storages.map(label => ({label, imageUrl: null}))}] : []),
      {name: "Rang", affectsPrice: false, values: colours.map(label => ({label, imageUrl: null}))},
    ];
    await client.query(
      `INSERT INTO products(id,store_id,name,category,description,published,option_groups,model) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (id) DO NOTHING`,
      [pid, STORE_ID, name, category, "Mahalliy sinov uchun namuna.", published, JSON.stringify(groups), name]
    );
    const ids = [];
    for (const [storage, colour, price, qty, active] of variants) {
      const vid = id(`variant/${name}/${storage}/${colour}`);
      const options = {...(storage ? {Xotira: storage} : {}), Rang: colour};
      await client.query(
        `INSERT INTO variants(id,store_id,product_id,sku,color,storage_label,price_uzs,quantity,active,option_values) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (id) DO NOTHING`,
        [vid, STORE_ID, pid, "DEV-" + vid.slice(0, 8).toUpperCase(), colour, storage, price, qty, active, JSON.stringify(options)]
      );
      ids.push([vid, price]);
    }
    variantIds.push(ids);
  }
  for (const [key, p, v, request, sale, fulfillment, status, days] of orders) {
    const oid = id("order/" + key);
    const [vid, price] = variantIds[p][v];
    await client.query(
      `INSERT INTO orders(id,store_id,status,source,request_status,sale_status,fulfillment_status,created_at) VALUES($1,$2,$3,'staff',$4,$5,$6, now() - make_interval(days => $7)) ON CONFLICT (id) DO NOTHING`,
      [oid, STORE_ID, status, request, sale, fulfillment, days]
    );
    await client.query(
      `INSERT INTO order_items(id,store_id,order_id,variant_id,quantity,unit_price_uzs) VALUES($1,$2,$3,$4,1,$5) ON CONFLICT (id) DO NOTHING`,
      [id("item/" + key), STORE_ID, oid, vid, price]
    );
  }
  await client.query("COMMIT");
  console.log(`Seeded ${products.length} products and ${orders.length} orders (existing rows left as they were).`);
} catch (e) {
  await client.query("ROLLBACK");
  throw e;
} finally {
  await client.end();
}
