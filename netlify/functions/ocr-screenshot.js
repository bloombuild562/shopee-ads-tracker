export async function handler(event) {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: JSON.stringify({ error: "Method not allowed" }) };
  }
  // Hubungkan ke provider OCR/vision pilihanmu memakai environment variable di Netlify.
  return {
    statusCode: 501,
    body: JSON.stringify({
      error: "Endpoint OCR belum dikonfigurasi di server",
    }),
  };
}
