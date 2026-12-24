export async function handler(event) {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: JSON.stringify({ error: "Method not allowed" }) };
  }

  try {
    const apiKey = process.env.OCR_API_KEY;
    if (!apiKey) {
      return {
        statusCode: 500,
        body: JSON.stringify({ error: "OCR_API_KEY belum diatur di Netlify" }),
      };
    }

    const body = JSON.parse(event.body || "{}");
    // Sesuaikan pemanggilan provider OCR yang kamu pakai di sini
    // Contoh: kirim base64/image ke layanan OCR pilihanmu lalu ambil angkanya

    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ok: true,
        receivedKeys: Object.keys(body),
      }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      body: JSON.stringify({ error: err.message || "Gagal memproses OCR" }),
    };
  }
}
