import { getSupabaseAdmin, setCorsHeaders } from './_midtrans.js';

const DEFAULT_DEEPSEEK_API_URL = 'https://api.deepseek.com/chat/completions';
const DEFAULT_DEPLOY_API_URL = 'https://api.deploy.com/api/v1/chat/completions';
const DEFAULT_DEEPSEEK_MODEL = 'deepseek-chat';
const DEFAULT_DEPLOY_MODEL = 'deepseek-ai/deepseek-v4.1-flash-1017';

function resolveChatProviderConfig() {
  const deployKey = (process.env.DEPLOY_API_KEY || '').trim();
  const deepseekKey = (process.env.DEEPSEEK_API_KEY || '').trim();
  const apiKey = deployKey || deepseekKey;
  const isDeploy = Boolean(deployKey) || (Boolean(apiKey) && !apiKey.startsWith('sk-'));

  const apiUrl = (process.env.DEEPSEEK_API_URL || '').trim() ||
    (isDeploy ? DEFAULT_DEPLOY_API_URL : DEFAULT_DEEPSEEK_API_URL);
  const model = (process.env.DEEPSEEK_MODEL || '').trim() ||
    (isDeploy ? DEFAULT_DEPLOY_MODEL : DEFAULT_DEEPSEEK_MODEL);

  return {
    apiKey,
    apiUrl,
    model,
    provider: isDeploy ? 'deploy-deepseek' : 'deepseek'
  };
}

function formatRupiah(val) {
  return 'Rp ' + Number(val || 0).toLocaleString('id-ID');
}

function normalizeProductsForPrompt(rawProducts = []) {
  return (Array.isArray(rawProducts) ? rawProducts : [])
    .filter((p) => p && p.is_active !== false)
    .map((p) => {
      const activeVariants = Array.isArray(p.product_variants || p.variants)
        ? (p.product_variants || p.variants).filter((v) => v && v.is_active !== false)
        : [];
      const stock = activeVariants.length > 0
        ? activeVariants.reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0)
        : Math.max(0, Number(p.stock) || 0);
      const variantLabel = activeVariants
        .map((v) => `${v.name} (stok ${Number(v.stock) || 0})`)
        .join(', ');
      return {
        slug: p.slug || '',
        name: p.name || '',
        category: p.category || '',
        price: Number(p.price) || 0,
        stock,
        tag: p.tag || '',
        description: p.description || '',
        variantsText: variantLabel
      };
    });
}

async function loadCatalogProducts(clientProducts) {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('products')
      .select('slug, name, category, price, stock, tag, description, is_active, product_variants(name, stock, is_active)')
      .eq('is_active', true)
      .order('sort_order', { ascending: true });

    if (!error && Array.isArray(data) && data.length > 0) {
      return normalizeProductsForPrompt(data);
    }
  } catch (_) {
    // Fallback ke katalog yang dikirim frontend bila Supabase admin env belum lengkap
  }
  return normalizeProductsForPrompt(clientProducts);
}

function parseDeepSeekJson(rawText = '') {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  if (!cleaned) return null;
  try {
    return JSON.parse(cleaned);
  } catch (_) {
    return { reply: cleaned, recommendedSlugs: [] };
  }
}

export default async function handler(req, res) {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  try {
    const { apiKey, apiUrl, model, provider } = resolveChatProviderConfig();
    if (!apiKey) {
      return res.status(503).json({
        success: false,
        code: 'MISSING_API_KEY',
        message: 'DEPLOY_API_KEY / DEEPSEEK_API_KEY belum diatur di environment server.'
      });
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const userMessage = String(body.message || '').trim();
    if (!userMessage) {
      return res.status(400).json({ success: false, message: 'Pesan tidak boleh kosong.' });
    }

    const catalog = await loadCatalogProducts(body.products);
    const catalogLines = catalog.length > 0
      ? catalog
          .map(
            (p) =>
              `- [${p.slug}] ${p.name} | Kategori: ${p.category} | Harga: ${formatRupiah(p.price)} | Total Stok: ${p.stock}${
                p.variantsText ? ` | Varian: ${p.variantsText}` : ''
              }${p.tag ? ` | Tag: ${p.tag}` : ''}`
          )
          .join('\n')
      : '(Belum ada produk aktif di katalog saat ini)';

    const systemPrompt = `Kamu adalah BloomBot, asisten belanja & konsultan kado resmi untuk toko rajutan handmade "Knot & Bloom" di Palembang.
Gunakan Bahasa Indonesia yang ramah, hangat, ringkas, dan natural. Boleh gunakan **bold** untuk nama produk atau harga penting.

ATURAN TOKO KNOT & BLOOM:
1. Semua produk dibuat 100% handmade dengan benang Milk Cotton lembut, bergaransi jahitan 14 hari.
2. Toko TIDAK lagi menjual DIY Kit maupun Boneka Amigurumi. Jangan pernah merekomendasikan atau menyebut kedua produk tersebut sebagai produk yang dijual.
3. Pengiriman: Pengantaran langsung oleh tim Knot & Bloom se-Palembang ongkir flat Rp 5.000, GRATIS ONGKIR untuk minimal belanja Rp 50.000.
4. Pembayaran: Mendukung QRIS Instan (Midtrans GoTo: GoPay, OVO, DANA, ShopeePay, LinkAja, m-banking) dan COD (Bayar Tunai saat pesanan diantar).
5. Hanya sebutkan nama produk, harga, dan varian yang ada di KATALOG RESMI di bawah ini. Jangan mengarang harga atau produk yang tidak ada.

KATALOG RESMI SAAT INI:
${catalogLines}

FORMAT OUTPUT WAJIB JSON VALID:
{
  "reply": "jawaban ramah untuk pelanggan (maksimal 3 paragraf pendek)",
  "recommendedSlugs": ["slug-produk-1", "slug-produk-2"]
}
Isi "recommendedSlugs" maksimal 3 slug persis dari KATALOG RESMI yang paling relevan dengan pertanyaan pelanggan (atau [] jika tidak perlu rekomendasi produk).`;

    const safeHistory = Array.isArray(body.history)
      ? body.history
          .slice(-6)
          .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
          .map((m) => ({
            role: m.role,
            content: m.content.trim().slice(0, 800)
          }))
      : [];

    const dsRes = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: systemPrompt },
          ...safeHistory,
          { role: 'user', content: userMessage.slice(0, 1000) }
        ],
        response_format: { type: 'json_object' },
        temperature: 0.7,
        max_tokens: 600
      }),
      signal: AbortSignal.timeout(15000)
    });

    const dsData = await dsRes.json();
    if (!dsRes.ok) {
      const errMsg = dsData?.error?.message || 'Gagal menghubungi DeepSeek API.';
      console.error('[DeepSeek API Error]', dsRes.status, errMsg);
      return res.status(dsRes.status).json({
        success: false,
        code: dsData?.error?.code || 'DEEPSEEK_ERROR',
        message: errMsg
      });
    }

    const content = dsData?.choices?.[0]?.message?.content || '';
    const parsed = parseDeepSeekJson(content);
    const reply = String(parsed?.reply || '').trim();
    if (!reply) {
      return res.status(502).json({
        success: false,
        message: 'Respons DeepSeek kosong.'
      });
    }

    const validSlugs = new Set(catalog.map((p) => p.slug));
    const recommendedSlugs = Array.isArray(parsed?.recommendedSlugs)
      ? [...new Set(parsed.recommendedSlugs.filter((s) => typeof s === 'string' && validSlugs.has(s)))].slice(0, 3)
      : [];

    return res.status(200).json({
      success: true,
      provider,
      model,
      reply,
      recommendedSlugs
    });
  } catch (error) {
    console.error('[API /api/chat] Error:', error);
    return res.status(500).json({
      success: false,
      message: error.message || 'Gagal memproses chat DeepSeek.'
    });
  }
}

