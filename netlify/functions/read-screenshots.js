export async function handler(event) {
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, X-Store-Username',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers, body: '' };
  }

  if (event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      headers,
      body: JSON.stringify({ error: 'Method not allowed' }),
    };
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({
        error: 'ANTHROPIC_API_KEY belum diatur di Environment variables Netlify.',
      }),
    };
  }

  try {
    const body = JSON.parse(event.body || '{}');
    const screenshots = Array.isArray(body.screenshots) ? body.screenshots : [];

    if (screenshots.length === 0) {
      return {
        statusCode: 400,
        headers,
        body: JSON.stringify({ error: 'Tidak ada screenshot yang dikirim.' }),
      };
    }

    const allowedMediaTypes = new Set([
      'image/png',
      'image/jpeg',
      'image/webp',
      'image/gif',
    ]);

    const contentBlocks = [];

    for (let i = 0; i < screenshots.length; i++) {
      const item = screenshots[i];
      const rawData = typeof item === 'string' ? item : item?.data || item?.base64 || item?.image || '';
      const explicitMime = typeof item === 'object' && item?.mimeType ? item.mimeType : '';

      let mediaType = explicitMime;
      let base64Data = rawData;

      const dataUrlMatch = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s.exec(rawData);
      if (dataUrlMatch) {
        mediaType = mediaType || dataUrlMatch[1];
        base64Data = dataUrlMatch[2];
      }

      base64Data = (base64Data || '').replace(/\s+/g, '');

      if (!base64Data || !allowedMediaTypes.has(mediaType)) {
        return {
          statusCode: 400,
          headers,
          body: JSON.stringify({
            error: `Format atau data gambar pada screenshot ke-${i + 1} tidak valid.`,
          }),
        };
      }

      contentBlocks.push({
        type: 'text',
        text: `Screenshot ke-${i + 1}:`,
      });

      contentBlocks.push({
        type: 'image',
        source: {
          type: 'base64',
          media_type: mediaType,
          data: base64Data,
        },
      });
    }

    contentBlocks.push({
      type: 'text',
      text: [
        'Baca seluruh screenshot performa iklan Shopee di atas dengan teliti.',
        'Kembalikan HANYA JSON valid tanpa markdown fence (tanpa ```json) dengan struktur:',
        '{',
        '  "summary": {',
        '    "impressions": number | null,',
        '    "clicks": number | null,',
        '    "ctr": number | null,',
        '    "conversions": number | null,',
        '    "cost": number | null,',
        '    "gmv": number | null,',
        '    "roas": number | null',
        '  },',
        '  "items": [',
        '    {',
        '      "screenshotIndex": 1,',
        '      "campaignName": string | null,',
        '      "impressions": number | null,',
        '      "clicks": number | null,',
        '      "ctr": number | null,',
        '      "conversions": number | null,',
        '      "cost": number | null,',
        '      "gmv": number | null,',
        '      "roas": number | null,',
        '      "notes": string',
        '    }',
        '  ]',
        '}',
        'Jika suatu angka tidak terlihat jelas atau tidak ada di gambar, isi null. Jangan mengarang angka.',
      ].join('\n'),
    });

    const response = await fetch('[https://api.anthropic.com/v1/messages](https://api.anthropic.com/v1/messages)', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 2048,
        messages: [
          {
            role: 'user',
            content: contentBlocks,
          },
        ],
      }),
    });

    const apiData = await response.json();

    if (!response.ok) {
      return {
        statusCode: response.status,
        headers,
        body: JSON.stringify({
          error: apiData?.error?.message || 'Gagal memanggil Anthropic API.',
          details: apiData,
        }),
      };
    }

    const rawText = (apiData.content || [])
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('\n')
      .trim();

    const cleanedText = rawText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    let parsedResult = null;
    try {
      parsedResult = JSON.parse(cleanedText);
    } catch {
      parsedResult = { rawText };
    }

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        ok: true,
        count: screenshots.length,
        data: parsedResult,
      }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({
        error: err?.message || 'Terjadi kesalahan internal saat memproses screenshot.',
      }),
    };
  }
}
