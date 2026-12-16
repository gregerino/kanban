import { supabase } from './supabase';

// supabase-js reports failures as `{ error }` instead of throwing, so unwrap every reply.
async function unwrap(query) {
  const { data, error, status } = await query;
  if (error) {
    // Gateway errors (e.g. 526) come with a whole HTML page as the message.
    const isHtml = /<\/?[a-z!]/i.test(error.message || '');
    const err = new Error(isHtml || !error.message ? `Servern svarar inte (${status})` : error.message);
    err.code = error.code;
    throw err;
  }
  return data;
}

// Without a session, row level security makes the table look empty rather than failing.
async function requireSession(userId) {
  const { data: { session } } = await supabase.auth.getSession();
  if (session?.user?.id !== userId) throw new Error('Sessionen har gått ut, logga in igen');
}

const row = (userId, board) => ({
  user_id: userId, board_id: board.id, data: board, updated_at: new Date().toISOString(),
});

export const boardsApi = {
  async fetchRows(userId) {
    await requireSession(userId);
    return unwrap(supabase.from('boards').select('board_id, data, updated_at')
      .eq('user_id', userId).order('updated_at', { ascending: true }));
  },

  // Returns the new version, or null if the board already exists in the cloud.
  async insert(userId, board) {
    try {
      const rows = await unwrap(supabase.from('boards').insert(row(userId, board)).select('updated_at'));
      return rows[0]?.updated_at ?? null;
    } catch (err) {
      if (err.code === '23505') return null; // unique_violation
      throw err;
    }
  },

  // Returns the new version, or null if the cloud row is no longer at `version`.
  async update(userId, board, version) {
    const rows = await unwrap(supabase.from('boards').update(row(userId, board))
      .eq('user_id', userId).eq('board_id', board.id).eq('updated_at', version).select('updated_at'));
    return rows[0]?.updated_at ?? null;
  },

  // Returns false if the cloud row is gone or no longer at `version`.
  async remove(userId, boardId, version) {
    const rows = await unwrap(supabase.from('boards').delete()
      .eq('user_id', userId).eq('board_id', boardId).eq('updated_at', version).select('board_id'));
    return rows.length > 0;
  },

  async fetchActiveId(userId) {
    const data = await unwrap(supabase.from('user_settings').select('active_board_id').eq('user_id', userId).maybeSingle());
    return data?.active_board_id || null;
  },

  async saveActiveId(userId, id) {
    await unwrap(supabase.from('user_settings').upsert({
      user_id: userId, active_board_id: id, updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' }));
  },
};
