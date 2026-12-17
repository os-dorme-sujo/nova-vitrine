import { createClient } from '@supabase/supabase-js';
import { url, publishableKey } from './supabase-config.js';

// A sessão fica na aba. Só o verificador PKCE precisa sobreviver à abertura do link em outra aba.
const storage = (key) => key.endsWith('-code-verifier') ? localStorage : sessionStorage;
export const supabase = createClient(url, publishableKey, {
    auth: {
        flowType: 'pkce',
        detectSessionInUrl: false,
        autoRefreshToken: true,
        persistSession: true,
        storage: {
            getItem: (key) => storage(key).getItem(key),
            setItem: (key, value) => storage(key).setItem(key, value),
            removeItem: (key) => storage(key).removeItem(key),
        },
    },
});
export const auth = supabase.auth;
export async function checked(request) {
    const { data, error } = await request;
    if (error) throw error;
    return data;
}

const callback = (mode) => location.origin + '/?flow=' + mode;

export async function completeRedirect() {
    const params = new URLSearchParams(location.search);
    const code = params.get('code');
    const mode = params.get('flow');
    if (!code && !params.has('error')) return;
    history.replaceState(null, '', '/');
    if (!code) throw new Error('callback');
    await checked(auth.exchangeCodeForSession(code));
    if (mode === 'reset') location.replace('#/redefinir');
    if (mode === 'store') location.replace('#/completar-loja');
}

export const login = (email, password) => checked(auth.signInWithPassword({ email, password }));
export const signup = (email, password, merchant) => checked(auth.signUp({
    email, password, options: { emailRedirectTo: callback(merchant ? 'store' : 'signup') },
}));
export const oauth = (provider) => checked(auth.signInWithOAuth({ provider, options: { redirectTo: callback('oauth') } }));
export const resetPassword = (email) => checked(auth.resetPasswordForEmail(email, { redirectTo: callback('reset') }));
export const changePassword = (password) => checked(auth.updateUser({ password }));
export const signOut = () => checked(auth.signOut({ scope: 'local' }));
