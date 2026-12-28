CREATE TABLE IF NOT EXISTS licenses(
 id uuid PRIMARY KEY, email_hash text NOT NULL, email text NOT NULL, code_hash text NOT NULL UNIQUE, sealed text NOT NULL, suffix text NOT NULL,
 status text NOT NULL CHECK(status in ('active','disabled','refunded')), until_day text, features text[] NOT NULL DEFAULT '{}',
 seq int NOT NULL DEFAULT 0, created timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS by_email ON licenses(email_hash);
CREATE TABLE IF NOT EXISTS devices(
 lic uuid REFERENCES licenses,dev text NOT NULL,pub text NOT NULL,model text NOT NULL,version text NOT NULL,os text NOT NULL,
 seen timestamptz NOT NULL DEFAULT now(),unbound timestamptz, PRIMARY KEY(lic,dev)
);
CREATE UNIQUE INDEX IF NOT EXISTS single_device ON devices(lic) WHERE unbound IS NULL;
CREATE TABLE IF NOT EXISTS nonce(lic uuid REFERENCES licenses,value text,at timestamptz DEFAULT now(),PRIMARY KEY(lic,value));
CREATE TABLE IF NOT EXISTS changes(lic uuid REFERENCES licenses,action text NOT NULL,at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS orders(
 id uuid PRIMARY KEY, receipt text UNIQUE NOT NULL,email_hash text NOT NULL,email text NOT NULL,amount int NOT NULL CHECK (amount>=0),channel text NOT NULL,
 state text NOT NULL CHECK(state in ('pending','paid','issued','expired','review','refunded')),
 renew uuid REFERENCES licenses,lic uuid REFERENCES licenses,prev_day text,new_day text,txn text UNIQUE,created timestamptz NOT NULL DEFAULT now(),paid timestamptz
);
CREATE TABLE IF NOT EXISTS events(id bigserial PRIMARY KEY,ref text,kind text NOT NULL,at timestamptz DEFAULT now());
CREATE OR REPLACE FUNCTION order_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' AND OLD.state IS DISTINCT FROM NEW.state AND NOT (
 (OLD.state IN ('pending','expired') AND NEW.state IN ('paid','review'))
 OR (OLD.state='pending' AND NEW.state='expired')
 OR (OLD.state='paid' AND NEW.state='issued')
 OR (OLD.state='issued' AND NEW.state='refunded')
 ) THEN RAISE EXCEPTION 'invalid transition'; END IF;
 IF TG_OP='INSERT' OR OLD.state IS DISTINCT FROM NEW.state THEN
 INSERT INTO events(ref,kind) VALUES(NEW.id::text,NEW.state); END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER orders_log BEFORE INSERT OR UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION order_transition();
CREATE TABLE IF NOT EXISTS attention(ref text,why text,at timestamptz DEFAULT now(), UNIQUE(ref,why));
CREATE TABLE IF NOT EXISTS mail(id uuid PRIMARY KEY,payload text NOT NULL,attempts int DEFAULT 0,send_at timestamptz DEFAULT now(),sent timestamptz);
CREATE TABLE IF NOT EXISTS security_failures(bucket text PRIMARY KEY,attempts int NOT NULL,until_ts timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(id text PRIMARY KEY,owner text NOT NULL,admin boolean NOT NULL,verified timestamptz DEFAULT now(),expires timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS pins(owner text PRIMARY KEY,digest text,expires timestamptz,tries int NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sends(owner text,at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS admins(id int PRIMARY KEY CHECK(id=1),pass text,seed text,setup text,expires timestamptz,last_step bigint);
CREATE TABLE IF NOT EXISTS audit(id bigserial PRIMARY KEY,action text NOT NULL,ref text NOT NULL,reason text NOT NULL,at timestamptz DEFAULT now());
CREATE OR REPLACE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'append only'; END $$;
CREATE OR REPLACE TRIGGER protect_audit BEFORE UPDATE OR DELETE OR TRUNCATE ON audit FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
CREATE OR REPLACE TRIGGER protect_events BEFORE UPDATE OR DELETE OR TRUNCATE ON events FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
CREATE TABLE IF NOT EXISTS releases(version text PRIMARY KEY,issued text,security boolean NOT NULL DEFAULT false,min_os text,bytes bigint,sha text,signature text,notes text,scope text NOT NULL,approved boolean DEFAULT false);

CREATE TABLE IF NOT EXISTS downloads(
 digest text primary key,lic uuid references licenses,seq int not null,dev text not null,version text references releases,
 expires timestamptz not null default now()+interval '10 minutes'
);
CREATE INDEX IF NOT EXISTS downloads_expiry ON downloads(expires);
