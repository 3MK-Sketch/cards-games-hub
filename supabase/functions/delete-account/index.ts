
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function respond(body: object, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', {
      headers: corsHeaders,
    });
  }

  if (req.method !== 'POST') {
    return respond(
      { ok: false, error: 'Method not allowed.' },
      405
    );
  }

  try {
    const authHeader = req.headers.get('Authorization');

    if (!authHeader?.startsWith('Bearer ')) {
      return respond(
        { ok: false, error: 'Authentication required.' },
        401
      );
    }

    const body = await req.json().catch(() => ({}));

    if (body.confirm !== true) {
      return respond(
        { ok: false, error: 'Explicit confirmation is required.' },
        400
      );
    }

    const url = Deno.env.get('SUPABASE_URL');
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

    if (!url || !anonKey || !serviceRoleKey) {
      console.error('Required environment variables are missing.');

      return respond(
        { ok: false, error: 'Server configuration error.' },
        500
      );
    }

    const userClient = createClient(url, anonKey, {
      global: {
        headers: { Authorization: authHeader },
      },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const {
      data: { user },
      error: userError,
    } = await userClient.auth.getUser();

    if (userError || !user) {
      return respond(
        {
          ok: false,
          error: 'Your session is invalid. Please sign in again.',
        },
        401
      );
    }

    const admin = createClient(url, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const { error: deleteError } =
      await admin.auth.admin.deleteUser(user.id);

    if (deleteError) {
      console.error('Account deletion failed:', deleteError.message);

      return respond(
        {
          ok: false,
          error: 'Could not delete your account. Please try again.',
        },
        500
      );
    }

    return respond({ ok: true });

  } catch (error) {
    console.error('Unexpected deletion error:', error);

    return respond(
      {
        ok: false,
        error: 'An unexpected server error occurred.',
      },
      500
    );
  }
});
