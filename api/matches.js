// Multi-provider football data proxy. Secrets remain server-side.
const SOCCER_BASE = "https://api.soccer-data.co/v1";
const API_FOOTBALL_BASE = "https://v3.football.api-sports.io";

function send(res, status, body, provider) {
  if (provider) res.setHeader("X-Data-Provider", provider);
  return res.status(status).json(body);
}
async function requestJson(url, headers) {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(12000) });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body?.errors?.[0] || body?.message || "Provider request failed (" + r.status + ")");
  return body;
}
function mapFixture(x) {
  const f = x.fixture || {}, teams = x.teams || {}, goals = x.goals || {};
  const status = f.status || {};
  const live = ["1H","HT","2H","ET","BT","P","LIVE"].includes(status.short);
  const finished = ["FT","AET","PEN"].includes(status.short);
  return {
    id: "af_" + f.id,
    status: live ? "live" : finished ? "finished" : status.short === "PST" ? "postponed" : "scheduled",
    competition: { name: x.league?.name || "Football" },
    competition_name: x.league?.name || "Football",
    home_team: { name: teams.home?.name || "Home" },
    away_team: { name: teams.away?.name || "Away" },
    score: { home: goals.home, away: goals.away },
    kickoff_at: f.date,
    live: { elapsed_minutes: status.elapsed, match_status: status.long || status.short }
  };
}
async function apiFootballList(key, q) {
  const params = new URLSearchParams();
  if (q.status === "live") params.set("live", "all");
  else {
    const date = q.date_from || q.date_to;
    if (date) params.set("date", date);
    if (q.page) params.set("page", q.page);
  }
  const body = await requestJson(API_FOOTBALL_BASE + "/fixtures?" + params, { "x-apisports-key": key });
  const rows = (body.response || []).map(mapFixture);
  return { data: rows, meta: { page: Number(q.page || 1), total_pages: body.paging?.total || 1, total: rows.length }, provider: "API-Football" };
}
const statNames = {
  "Ball Possession":"ball_possession", "Total Shots":"total_shots",
  "Shots on Goal":"shots_on_target", "Corner Kicks":"corner_kicks",
  "Fouls":"fouls", "Yellow Cards":"yellow_cards", "Red Cards":"red_cards",
  "Goalkeeper Saves":"goalkeeper_saves", "Total passes":"total_passes",
  "Passes accurate":"accurate_passes", "Offsides":"offsides",
  "Shots off Goal":"shots_off_goal", "Blocked Shots":"blocked_shots"
};
async function apiFootballStats(key, fixtureId) {
  const body = await requestJson(API_FOOTBALL_BASE + "/fixtures?id=" + fixtureId, { "x-apisports-key": key });
  const row = body.response?.[0];
  if (!row) throw new Error("Fixture not found in API-Football");
  const raw = await requestJson(API_FOOTBALL_BASE + "/fixtures/statistics?fixture=" + fixtureId, { "x-apisports-key": key });
  const homeId = row.teams?.home?.id, awayId = row.teams?.away?.id;
  const stats = {};
  for (const item of raw.response || []) {
    const side = item.team?.id === homeId ? "home" : item.team?.id === awayId ? "away" : null;
    if (!side) continue;
    for (const s of item.statistics || []) {
      const k = statNames[s.type];
      if (!k) continue;
      if (!stats[k]) stats[k] = { all: {} };
      let v = s.value;
      if (typeof v === "string" && v.endsWith("%")) v = Number(v.slice(0,-1));
      stats[k].all[side] = v;
    }
  }
  const mapped = mapFixture(row);
  return { data: { meta: { elapsed_minutes: mapped.live.elapsed_minutes, home_goals: mapped.score.home, away_goals: mapped.score.away, match_status: mapped.live.match_status }, stats }, provider: "API-Football" };
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return send(res,405,{error:"Method not allowed"}); }

  const q = req.query || {};
  const matchId = typeof q.match_id === "string" ? q.match_id : "";
  const view = typeof q.view === "string" ? q.view : "";
  const soccerKey = process.env.SOCCER_DATA_KEY;
  const apiFootballKey = process.env.API_FOOTBALL_KEY;

  if (matchId.startsWith("af_")) {
    if (!/^af_\\d+$/.test(matchId) || view !== "live-stats") return send(res,400,{error:"Invalid API-Football match request"});
    if (!apiFootballKey) return send(res,503,{error:"API_FOOTBALL_KEY is not configured in Vercel"});
    try { return send(res,200,await apiFootballStats(apiFootballKey,matchId.slice(3)),"API-Football"); }
    catch(e) { return send(res,502,{error:"API-Football statistics unavailable",detail:e.message},"API-Football"); }
  }

  if (!soccerKey && !apiFootballKey) return send(res,503,{error:"Configure SOCCER_DATA_KEY or API_FOOTBALL_KEY in Vercel."});
  if (matchId) {
    if (!/^match_[a-z0-9]{12}$/i.test(matchId)) return send(res,400,{error:"Invalid match_id"});
    if (!soccerKey) return send(res,503,{error:"This match belongs to Soccer Data; configure SOCCER_DATA_KEY."});
    if (!["live-stats","stats","timeline"].includes(view)) return send(res,400,{error:"Unsupported match view"});
    const suffix = view === "live-stats" ? "live-stats" : view;
    try {
      const body=await requestJson(SOCCER_BASE+"/matches/"+encodeURIComponent(matchId)+"/"+suffix,{"X-Api-Key":soccerKey,"Accept":"application/json"});
      return send(res,200,body,"Soccer Data");
    } catch(e) { return send(res,502,{error:"Soccer Data API request failed",detail:e.message},"Soccer Data"); }
  }

  for (const name of ["status","date_from","date_to","team_id","competition_id","season_id","page","utc_offset"]) {
    const value=q[name]; if(typeof value==="string"&&value.trim()) { /* validated below; preserve query */ }
  }
  if (q.status && !["live","scheduled","finished","postponed","cancelled"].includes(q.status)) return send(res,400,{error:"Invalid status"});
  let primaryError=null;
  if (soccerKey) {
    try {
      const params=new URLSearchParams();
      for(const name of ["status","date_from","date_to","team_id","competition_id","season_id","page","utc_offset"]) if(typeof q[name]==="string"&&q[name].trim()) params.set(name,q[name].trim());
      const body=await requestJson(SOCCER_BASE+"/matches"+(params.size?"?"+params:""),{"X-Api-Key":soccerKey,"Accept":"application/json"});
      if(Array.isArray(body.data)&&body.data.length) return send(res,200,body,"Soccer Data");
      primaryError="Soccer Data returned no matches";
    } catch(e) { primaryError=e.message; }
  }
  if (apiFootballKey) {
    try {
      const fallback=await apiFootballList(apiFootballKey,q);
      fallback.meta.primary_provider_note=primaryError || "Soccer Data key is not configured";
      return send(res,200,fallback,"API-Football");
    } catch(e) {
      return send(res,502,{error:"Both football data providers failed",soccer_data:primaryError,api_football:e.message});
    }
  }
  return send(res,200,{data:[],meta:{total:0,total_pages:1},provider:"Soccer Data",warning:primaryError+"; configure API_FOOTBALL_KEY to enable fallback."},"Soccer Data");
};
