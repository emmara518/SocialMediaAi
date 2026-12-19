import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

/**
 * Local preview: the real app on a real Postgres (pglite) with the demo
 * catalogue plus a sample order history, so the strategist screen has numbers.
 *
 * Usage: PORT=4173 ADMIN_EMAIL=... ADMIN_PASSWORD=... npx tsx scripts/preview.ts
 */

process.env['NODE_ENV'] = 'production';
process.env['ADMIN_EMAIL'] = process.env['ADMIN_EMAIL'] || 'admin@luster.test';
process.env['ADMIN_PASSWORD'] = process.env['ADMIN_PASSWORD'] || 'preview-admin-password';
process.env['SESSION_SECRET'] = process.env['SESSION_SECRET'] || 'preview-session-secret-1234567890';
process.env['META_APP_SECRET'] = process.env['META_APP_SECRET'] || 'preview-app-secret';
process.env['PORT'] = process.env['PORT'] || '4173';
process.env['APP_URL'] = process.env['APP_URL'] || `http://127.0.0.1:${process.env['PORT']}`;
delete process.env['VERCEL'];

const here = path.dirname(fileURLToPath(import.meta.url));
const schema = fs.readFileSync(path.join(here, '..', 'server', 'schema.sql'), 'utf8');

const db = await PGlite.create();
const { setDbExecutor } = await import('../server/db.ts');
setDbExecutor({
  async query<T>(sql: string, params?: unknown[]) {
    const result = await db.query(sql, params as unknown[] | undefined);
    return { rows: result.rows as T[], rowCount: result.affectedRows ?? result.rows.length };
  },
});

await db.exec(schema);
const { seedMockData } = await import('../server/seedData.ts');
const seeded = await seedMockData();
console.log('seeded:', seeded.counts);

const { many, query } = await import('../server/db.ts');
const prices = await many<{ product_id: string; size: string; price: string }>(
  `select product_id, size, price from product_prices where tier = 'retail' and market = 'EG'`
);
const products = await many<{ id: string; name: string }>('select id, name from products');
const nameById = new Map(products.map((product) => [product.id, product.name]));
const DAY = 24 * 60 * 60 * 1000;

for (const row of prices) {
  await query(
    `insert into product_costs (product_id, market, size, unit_cost, effective_from)
     values ($1, 'EG', $2, $3, now() - interval '40 days') on conflict do nothing`,
    [row.product_id, row.size, Math.round(Number(row.price) * 0.55)]
  );
}

const customers = await many<{ id: string }>(`select id from customers where market = 'EG' limit 12`);
let index = 0;
for (let day = 44; day >= 0; day -= 1) {
  for (let n = 0; n < (day % 7 === 0 ? 2 : 1); n += 1) {
    index += 1;
    const id = `smp-${String(index).padStart(3, '0')}`;
    const price = prices[index % prices.length]!;
    const quantity = index % 5 === 0 ? 3 : index % 3 === 0 ? 2 : 1;
    const unitPrice = Number(price.price);
    const unitCost = Math.round(unitPrice * 0.55);
    const goodsTotal = unitPrice * quantity;
    const shippingCharged = day > 20 ? 45 : 60;
    const shippingCost = 55;
    const codFee = index % 4 === 0 ? 12 : 8;
    const createdAt = new Date(Date.now() - day * DAY - (index % 9) * 3600 * 1000);
    let status = 'delivered';
    const paymentMethod = index % 5 === 0 ? 'prepaid' : 'cod';
    let codStatus: string | null = paymentMethod === 'cod' ? 'collected' : 'n_a';
    if (index % 11 === 0) codStatus = 'refused';
    else if (index % 7 === 0) {
      status = 'approved';
      codStatus = paymentMethod === 'cod' ? 'pending' : 'n_a';
    } else if (index % 13 === 0) {
      status = 'pending_approval';
      codStatus = null;
    }
    const deliveredAt = status === 'delivered' ? new Date(createdAt.getTime() + 2 * DAY) : null;
    const collectedAt =
      codStatus === 'collected' && deliveredAt ? new Date(deliveredAt.getTime() + 6 * 3600 * 1000) : null;
    await query(
      `insert into orders (id, status, customer_id, market, pricing_tier, created_at, updated_at,
         customer_confirmed_at, goods_total, discount_amount, shipping_charged, shipping_cost,
         cod_fee, order_total, payment_method, cod_status, delivered_at, collected_at)
       values ($1,$2,$3,'EG',$4,$5,$5,$5,$6,0,$7,$8,$9,$10,$11,$12,$13,$14) on conflict (id) do nothing`,
      [
        id, status, customers[index % customers.length]!.id,
        quantity >= 3 ? 'wholesale' : 'retail', createdAt, goodsTotal,
        shippingCharged, shippingCost, codFee, goodsTotal + shippingCharged,
        paymentMethod, codStatus, deliveredAt, collectedAt,
      ]
    );
    await query(
      `insert into order_items (order_id, position, product_id, product_name, product_image, size, quantity, unit_price, unit_cost)
       values ($1,0,$2,$3,'',$4,$5,$6,$7) on conflict (order_id, position) do nothing`,
      [id, price.product_id, nameById.get(price.product_id) ?? price.product_id, price.size, quantity, unitPrice, unitCost]
    );
  }
}
console.log(`sample orders: ${index}`);

await import('../server.ts');
