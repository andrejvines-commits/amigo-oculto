const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, '');
const ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

const MODE = import.meta.env.VITE_APP_MODE || 'local';
export const isLocalMode = MODE === 'local';
export const isConfigured = isLocalMode || (MODE === 'supabase' && Boolean(SUPABASE_URL && ANON_KEY));

export class ApiError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

export async function api<T>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  if (!isConfigured) throw new ApiError('config', 'Configure VITE_APP_MODE e as credenciais públicas do Supabase. Veja o README.');
  if (isLocalMode) {
    const { localApi } = await import('./localApi');
    return await localApi(action, payload) as T;
  }
  let res: Response;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/amigo-oculto`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: ANON_KEY!, Authorization: `Bearer ${ANON_KEY}` },
      body: JSON.stringify({ action, ...payload }),
    });
  } catch {
    throw new ApiError('network', 'Sem conexão com o servidor. Verifique sua internet.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? 'error', data.message ?? 'Algo deu errado. Tente novamente.');
  return data as T;
}

export interface PublicGroup {
  code: string;
  name: string;
  eventDate: string | null;
  suggestedValue: string | null;
  rules: string | null;
  drawn: boolean;
  participants?: { name: string; claimed: boolean }[];
}

export interface ResultData {
  receiver: string;
  groupName: string;
}
