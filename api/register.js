import { getSupabaseAdmin, setCorsHeaders } from './_midtrans.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isDuplicateUserError(error) {
  const msg = String(error?.message || '').toLowerCase();
  const code = String(error?.code || '').toLowerCase();
  return (
    code === 'email_exists' ||
    code === 'user_already_exists' ||
    msg.includes('already been registered') ||
    msg.includes('already exists') ||
    msg.includes('already registered')
  );
}

function mapAdminCreateError(error) {
  const msg = String(error?.message || '');
  if (isDuplicateUserError(error)) {
    return { status: 409, message: 'Email ini sudah terdaftar. Silakan langsung masuk ke akunmu.' };
  }
  if (msg.toLowerCase().includes('password')) {
    return { status: 400, message: 'Kata sandi minimal 6 karakter.' };
  }
  if (msg.toLowerCase().includes('email')) {
    return { status: 400, message: 'Format email tidak valid.' };
  }
  return { status: 500, message: msg || 'Gagal membuat akun. Silakan coba lagi.' };
}

async function findAuthUserByEmail(supabase, targetEmail) {
  let page = 1;
  const perPage = 200;

  while (page <= 10) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage });
    if (error || !Array.isArray(data?.users) || data.users.length === 0) {
      return null;
    }

    const found = data.users.find(
      (u) => String(u.email || '').trim().toLowerCase() === targetEmail
    );
    if (found) return found;
    if (data.users.length < perPage) break;
    page += 1;
  }

  return null;
}

export default async function handler(req, res) {
  setCorsHeaders(res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  try {
    const { email, password, fullName, phone = '', address = '' } = req.body || {};

    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPassword = String(password || '').trim();
    const cleanName = String(fullName || '').trim();
    const cleanPhone = String(phone || '').trim();
    const cleanAddress = String(address || '').trim();

    if (!cleanName || !cleanEmail || !cleanPassword) {
      return res.status(400).json({
        success: false,
        message: 'Mohon lengkapi nama lengkap, email, dan kata sandi.'
      });
    }

    if (!EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({
        success: false,
        message: 'Format email tidak valid.'
      });
    }

    if (cleanPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Kata sandi minimal 6 karakter.'
      });
    }

    const supabase = getSupabaseAdmin();
    const userMetadata = {
      full_name: cleanName,
      phone: cleanPhone,
      address: cleanAddress
    };

    const { data, error } = await supabase.auth.admin.createUser({
      email: cleanEmail,
      password: cleanPassword,
      email_confirm: true,
      user_metadata: userMetadata
    });

    if (error) {
      // Jika user lama sempat terdaftar sebelum fitur tanpa-verifikasi aktif & belum dikonfirmasi,
      // aktifkan akun tersebut tanpa menyentuh akun yang sudah terkonfirmasi.
      if (isDuplicateUserError(error)) {
        const existingUser = await findAuthUserByEmail(supabase, cleanEmail);
        if (existingUser && !existingUser.email_confirmed_at) {
          const { data: updated, error: updateErr } = await supabase.auth.admin.updateUserById(
            existingUser.id,
            {
              password: cleanPassword,
              email_confirm: true,
              user_metadata: userMetadata
            }
          );

          if (!updateErr && updated?.user) {
            return res.status(200).json({
              success: true,
              user: {
                id: updated.user.id,
                email: updated.user.email,
                fullName: cleanName,
                phone: cleanPhone,
                address: cleanAddress
              }
            });
          }
        }
      }

      const mapped = mapAdminCreateError(error);
      return res.status(mapped.status).json({
        success: false,
        message: mapped.message
      });
    }

    return res.status(200).json({
      success: true,
      user: {
        id: data.user.id,
        email: data.user.email,
        fullName: cleanName,
        phone: cleanPhone,
        address: cleanAddress
      }
    });
  } catch (err) {
    console.error('[API /api/register] Error:', err);
    return res.status(500).json({
      success: false,
      message: err?.message || 'Gagal memproses pendaftaran akun.'
    });
  }
}
