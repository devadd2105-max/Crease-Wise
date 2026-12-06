CREATE TABLE data_sources (id INTEGER PRIMARY KEY, name TEXT, url TEXT, licence TEXT, imported_on TEXT);
CREATE TABLE teams (id TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE players (id INTEGER PRIMARY KEY, cricsheet_key TEXT UNIQUE NOT NULL, name TEXT NOT NULL);
CREATE TABLE venues (id INTEGER PRIMARY KEY, name TEXT NOT NULL, city TEXT);
CREATE TABLE matches (id TEXT PRIMARY KEY, season INTEGER, date TEXT, match_no INTEGER, stage TEXT,
  venue_id INTEGER REFERENCES venues(id), team1 TEXT REFERENCES teams(id), team2 TEXT REFERENCES teams(id),
  toss_winner TEXT, toss_decision TEXT, winner TEXT, result TEXT, source_id INTEGER REFERENCES data_sources(id));
CREATE TABLE innings (match_id TEXT REFERENCES matches(id), n INTEGER, team TEXT, runs INTEGER, wickets INTEGER,
  legal_balls INTEGER, PRIMARY KEY (match_id, n));
CREATE TABLE deliveries (match_id TEXT, innings INTEGER, seq INTEGER, over_no INTEGER, batter INTEGER, bowler INTEGER,
  non_striker INTEGER, batter_runs INTEGER, wides INTEGER, noballs INTEGER, byes INTEGER, legbyes INTEGER, penalty INTEGER,
  PRIMARY KEY (match_id, innings, seq));
CREATE TABLE dismissals (match_id TEXT, innings INTEGER, seq INTEGER, kind TEXT, player_out INTEGER, fielder INTEGER);
CREATE INDEX i_del_batter ON deliveries(batter);
CREATE INDEX i_del_bowler ON deliveries(bowler);
CREATE INDEX i_match_season ON matches(season);
