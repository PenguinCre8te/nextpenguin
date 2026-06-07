DROP TABLE IF EXISTS transit_stops;

CREATE TABLE transit_stops (
    id INTEGER PRIMARY KEY AUTOINCREMENT,

    -- Route metadata
    route_id TEXT,              -- Line Code (MTR/LR) or routeId (TD feeds)
    company_code TEXT,          -- 'bus', 'gmb', 'ferry', 'ptram', 'tram', 'mtr', 'lightrail', 'kmb'
    route_name_e TEXT,
    route_type INTEGER,
    route_seq INTEGER,
    stop_seq INTEGER,

    -- Stop identifiers
    stop_id TEXT,               -- Use TEXT to support KMB hash IDs and numeric codes
    stop_pick_drop INTEGER,

    -- Stop names
    stop_name_c TEXT,
    stop_name_e TEXT,

    -- Coordinates (nullable for MTR/LR until enriched)
    lat REAL,
    lng REAL
);

-- Indexes for fast lookups
CREATE INDEX idx_transit_coords ON transit_stops (lat, lng);
CREATE INDEX idx_transit_stop_id ON transit_stops (stop_id);
