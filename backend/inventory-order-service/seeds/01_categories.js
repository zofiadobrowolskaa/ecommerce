// domain seed: ensures the four fixed-id categories exist
// idempotent via upsert; must NOT touch the products table - products are owned
// by the seeder Job's saga, so deleting them here wiped them on every pg-service restart

exports.seed = async function(knex) {
  // upsert fixed-id categories without deleting anything (preserves seeded products)
  await knex('categories')
    .insert([
      { id: 1, name: 'Earrings' },
      { id: 2, name: 'Rings' },
      { id: 3, name: 'Necklaces' },
      { id: 4, name: 'Bracelets' }
    ])
    .onConflict('id')
    .merge();

  // keep the sequence above the seeded ids so future inserts don't collide
  await knex.raw("SELECT setval('categories_id_seq', (SELECT MAX(id) FROM categories))");
};
