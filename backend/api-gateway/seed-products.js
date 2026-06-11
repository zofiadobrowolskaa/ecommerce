// runs one-shot seeder for microservices stack
// triggers hybrid saga to populate postgres and mongodb
const fs = require('fs');

// sets gateway url with fallback to localhost
// uses env variable when running inside docker
const GATEWAY_URL = process.env.SEED_GATEWAY_URL || 'http://localhost:3000';

// keycloak token endpoint + the seeder's confidential client credentials.
// the seeder is a machine client: it logs in with client credentials and gets a token
// carrying the narrow catalog-writer role, which the gateway requires to create products.
const TOKEN_URL = process.env.KEYCLOAK_TOKEN_URI || 'http://localhost:8080/realms/aura/protocol/openid-connect/token';
const CLIENT_ID = process.env.SEED_CLIENT_ID || 'aura-seeder';
const CLIENT_SECRET = process.env.SEED_CLIENT_SECRET || 'seeder-secret';

// requests an access token from keycloak using the client credentials grant (no user involved)
const getAccessToken = async () => {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET
    })
  });
  if (!res.ok) throw new Error(`failed to obtain seeder token: ${res.status}`);
  return (await res.json()).access_token;
};

const categoryMap = {
  "Earrings": 1,
  "Rings": 2,
  "Necklaces": 3,
  "Bracelets": 4
};

const seedProducts = async () => {
  try {
    const rawData = fs.readFileSync('./products.json', 'utf-8');
    const products = JSON.parse(rawData);

    // authenticate once up front and reuse the token for every seed request
    const accessToken = await getAccessToken();
    console.log(`Found ${products.length} base products to seed...`);

    for (const product of products) {
      // transforms legacy json into api gateway payload
      const productDataToSave = {
        sku: product.id, // maps primary identifier to sku
        name: product.name,
        description: product.description,
        price: Number(product.price),
        category_id: categoryMap[product.category] || 1,
        rating: Number(product.rating) || 5,
        tags: product.tags || [],
        aboutMaterials: product.aboutMaterials || {},
        gallery: product.gallery || [],

        // normalizes variant structure for catalog service
        variants: product.variants.map((v) => ({
          id: v.id,
          color: v.color,
          priceAdjustment: Number(v.priceAdjustment) || 0,
          imageUrl: v.imageUrl,
          size: v.size || [],
          stock: 100 // sets default stock value for seeding
        }))
      };

      // posts products sequentially to trigger gateway saga individually
      const response = await fetch(`${GATEWAY_URL}/api/products`, {
        method: 'POST',
        // attach the bearer token so the gateway accepts the protected create-product call
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify(productDataToSave)
      });

      if (response.ok) {
        console.log(`success: Added ${product.name}`);
      } else {
        // pretty-prints error envelope for diagnostics
        const error = await response.json().catch(() => ({}));
        console.log(`error for ${product.name}:`, JSON.stringify(error, null, 2));
      }
    }

    console.log('seeding complete!');
  } catch (err) {
    console.error('critical script error:', err);
  }
};

seedProducts();