// Bitcoin Rider — leaderboard: Supabase when configured, localStorage otherwise
(function () {
  const LOCAL_KEY = 'br_local_scores_v1';
  let client = null;

  function init() {
    if (BR.SUPABASE_URL && BR.SUPABASE_ANON_KEY && window.supabase) {
      client = window.supabase.createClient(BR.SUPABASE_URL, BR.SUPABASE_ANON_KEY);
    }
  }

  function isShared() { return !!client; }

  function readLocal() {
    try { return JSON.parse(localStorage.getItem(LOCAL_KEY)) || []; }
    catch (e) { return []; }
  }

  function writeLocal(rows) {
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify(rows.slice(0, 200))); } catch (e) {}
  }

  // entry: {initials, score, period, time_ms, flips, finished}
  async function submit(entry) {
    entry.initials = String(entry.initials || 'AAA').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3).padEnd(3, 'A');
    if (client) {
      const { error } = await client.from('scores').insert(entry);
      if (error) throw error;
    } else {
      const rows = readLocal();
      rows.push({ ...entry, created_at: new Date().toISOString() });
      rows.sort((a, b) => b.score - a.score);
      writeLocal(rows);
    }
  }

  async function top(period, limit) {
    limit = limit || 10;
    if (client) {
      const { data, error } = await client
        .from('scores').select('initials,score,time_ms,flips,finished,created_at')
        .eq('period', period)
        .order('score', { ascending: false })
        .limit(limit);
      if (error) throw error;
      return data;
    }
    return readLocal().filter(r => r.period === period).sort((a, b) => b.score - a.score).slice(0, limit);
  }

  BR.leaderboard = { init, isShared, submit, top };
})();
