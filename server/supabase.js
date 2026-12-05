const { createClient } = require("@supabase/supabase-js");

const supabaseUrl = (process.env.SUPABASE_URL || "").trim();
const supabaseSecretKey = (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ""
).trim();

if (!supabaseUrl || !supabaseSecretKey) {
    throw new Error(
        "Konfigurasi server/.env belum lengkap: SUPABASE_URL dan SUPABASE_SECRET_KEY wajib diisi untuk menjalankan backend lokal."
    );
}

const supabase = createClient(supabaseUrl, supabaseSecretKey);

module.exports = supabase;