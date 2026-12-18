import { getStore } from '@netlify/blobs';

const DEFAULT_SITE_ID = '65232e1d-fdfb-4c14-ac96-42b0cc2a023e';

export function getBlobsStore(name) {
  const siteID =
    process.env.NETLIFY_SITE_ID ||
    process.env.SITE_ID ||
    process.env.NETLIFY_BLOBS_SITE_ID ||
    DEFAULT_SITE_ID;

  const token =
    process.env.NETLIFY_API_TOKEN ||
    process.env.NETLIFY_BLOBS_TOKEN;

  if (!token) {
    throw new Error('Token Netlify Blobs belum terbaca di runtime (NETLIFY_API_TOKEN kosong).');
  }

  return getStore({ name, siteID, token });
}
