import 'dotenv/config';
import { isDbConfigured, many, query } from '../server/db.ts';

/**
 * Sample order history so the strategist has something real to measure.
 *
 * This is demo data, clearly separated by the `smp-` id prefix:
 *   delete from orders where id like 'smp-%';
 *   delete from product_costs where product_id like 'smp-cost-%' or effective_from < now() - interval '40 days';
 *
 * Costs are derived from the recorded retail price (55% of retail), which is a
 * demo assumption, not a real cost. Run: npx tsx scripts/sample-history.ts
 */

const DAY = 24 * 60 * 60 * 1000;
const COST_RATIO = 0.55;

if (!isDbConfigured()) {
  console.error('DATABASE_URL is not set.');
  process.exit(1);
}

const prices = await many<{ product_id: string; size: string; price: string; market: string }>(
  `select product_id, size, price, market from product_prices where tier = 'retail' and market = 'EG'`
);
if (prices.length === 0) {
  console.error('No retail prices found — seed the catalogue first.');
  process.exit(1);
}

const products = await many<{ id: string; name: string }>('select id, name from products');
const nameById = new Map(products.map((product) => [product.id, product.name]));

for (const row of prices) {
  const cost = Math.round(Number(row.price) * COST_RATIO);
  await query(
    `insert into product_costs (product_id, market, size, unit_cost, effective_from)
     values ($1, 'EG', $2, $3, now() - interval '40 days')
     on conflict do nothing`,
    [row.product_id, row.size, cost]
  );
}

const existing = await many<{ id: string }>(`select id from orders where id like 'smp-%'`);
if (existing.length > 0) {
  console.log(`Sample history already present (${existing.length} orders). Nothing to do.`);
  process.exit(0);
}

const customers = await many<{ id: string }>(`select id from customers where market = 'EG' limit 12`);
if (customers.length === 0) {
  console.error('No EG customers to attach orders to.');
  process.exit(1);
}

// A deterministic spread across 45 days: 62 orders, mixed outcomes, one
// refused-COD cluster so the refusal rule has something to find.
let index = 0;
for (let day = 44; day >= 0; day -= 1) {
  const perDay = day % 7 === 0 ? 2 : 1;
  for (let n = 0; n < perDay; n += 1) {
    index += 1;
    const id = `smp-${String(index).padStart(3, '0')}`;
    const price = prices[index % prices.length]!;
    const quantity = index % 5 === 0 ? 3 : index % 3 === 0 ? 2 : 1;
    const unitPrice = Number(price.price);
    const unitCost = Math.round(unitPrice * COST_RATIO);
    const goodsTotal = unitPrice * quantity;
    const shippingCharged = day > 20 ? 45 : 60;
    const shippingCost = 55;
    const codFee = index % 4 === 0 ? 12 : 8;
    const createdAt = new Date(Date.now() - day * DAY - (index % 9) * 3600 * 1000);
    const customerId = customers[index % customers.length]!.id;

    // Outcome mix: mostly delivered and collected, a refusal cluster, some
    // still open so the panel keeps pending orders.
    let status = 'delivered';
    let paymentMethod = index % 5 === 0 ? 'prepaid' : 'cod';
    let codStatus: string | null = paymentMethod === 'cod' ? 'collected' : 'n_a';
    if (index % 11 === 0) {
      status = 'delivered';
      codStatus = 'refused';
    } else if (index % 7 === 0) {
      status = 'approved';
      codStatus = paymentMethod === 'cod' ? 'pending' : 'n_a';
    } else if (index % 13 === 0) {
      status = 'pending_approval';
      codStatus = null;
    }

    const deliveredAt =
      status === 'delivered' ? new Date(createdAt.getTime() + 2 * DAY) : null;
    const collectedAt =
      codStatus === 'collected' && deliveredAt ? new Date(deliveredAt.getTime() + 6 * 3600 * 1000) : null;

    await query(
      `insert into orders
         (id, status, customer_id, market, pricing_tier, created_at, updated_at,
          customer_confirmed_at, goods_total, discount_amount, shipping_charged,
          shipping_cost, cod_fee, order_total, payment_method, cod_status,
          delivered_at, collected_at)
       values ($1, $2, $3, 'EG', $4, $5, $5, $5, $6, 0, $7, $8, $9, $10, $11, $12, $13, $14)
       on conflict (id) do nothing`,
      [
        id,
        status,
        customerId,
        quantity >= 3 ? 'wholesale' : 'retail',
        createdAt,
        goodsTotal,
        shippingCharged,
        shippingCost,
        codFee,
        goodsTotal + shippingCharged,
        paymentMethod,
        codStatus,
        deliveredAt,
        collectedAt,
      ]
    );

    await query(
      `insert into order_items (order_id, position, product_id, product_name, product_image, size, quantity, unit_price, unit_cost)
       values ($1, 0, $2, $3, '', $4, $5, $6, $7)
       on conflict (order_id, position) do nothing`,
      [id, price.product_id, nameById.get(price.product_id) ?? price.product_id, price.size, quantity, unitPrice, unitCost]
    );
  }
}

console.log(`Inserted ${index} sample orders (smp-*) with costs for ${prices.length} product/size pairs.`);
