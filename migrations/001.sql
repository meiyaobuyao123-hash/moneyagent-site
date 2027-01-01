CREATE TABLE IF NOT EXISTS licenses(
 id uuid PRIMARY KEY, email_hash text, email text, code_hash text NOT NULL UNIQUE, sealed text NOT NULL, suffix text NOT NULL,
 status text NOT NULL CHECK(status in ('active','disabled','refunded')), activated timestamptz, expires_at timestamptz, activation_limit timestamptz, perpetual boolean not null default false, tester boolean not null default false, features text[] NOT NULL DEFAULT '{}',
 seq int NOT NULL DEFAULT 0, created timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS by_email ON licenses(email_hash);
CREATE TABLE IF NOT EXISTS devices(
 lic uuid REFERENCES licenses,dev text NOT NULL,pub text NOT NULL,model text NOT NULL,version text NOT NULL,os text NOT NULL,
 seen timestamptz NOT NULL DEFAULT now(),bound timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(lic,dev)
);
CREATE UNIQUE INDEX IF NOT EXISTS single_device ON devices(lic);
CREATE TABLE IF NOT EXISTS nonce(lic uuid REFERENCES licenses,value text,at timestamptz DEFAULT now(),PRIMARY KEY(lic,value));
CREATE TABLE IF NOT EXISTS changes(lic uuid REFERENCES licenses,action text NOT NULL,at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS orders(
 id uuid PRIMARY KEY, receipt text UNIQUE NOT NULL,amount int NOT NULL CHECK (amount>=0),channel text NOT NULL,
 state text NOT NULL CHECK(state in ('pending','paid','issued','expired','review','refunded')),
 renew uuid REFERENCES licenses,lic uuid REFERENCES licenses,days int NOT NULL CHECK (days in (3,7,365) or days between 8 and 359),annual int NOT NULL,agreement text NOT NULL, agreed timestamptz NOT NULL DEFAULT now(), starts timestamptz,ends timestamptz, payment_method text, refund_request timestamptz,refunded_amount int,issued_hash text,txn text UNIQUE,created timestamptz NOT NULL DEFAULT now(),paid timestamptz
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

CREATE TABLE IF NOT EXISTS accounts(owner text primary key, address text not null);
CREATE TABLE IF NOT EXISTS reminders(lic uuid references licenses, expiry timestamptz, tier int, primary key(lic,expiry,tier));
CREATE OR REPLACE FUNCTION immutable_binding() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.dev IS DISTINCT FROM OLD.dev OR NEW.lic IS DISTINCT FROM OLD.lic OR NEW.bound IS DISTINCT FROM OLD.bound THEN RAISE EXCEPTION 'immutable binding'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER freeze_device BEFORE UPDATE ON devices FOR EACH ROW EXECUTE FUNCTION immutable_binding();
CREATE OR REPLACE TRIGGER retain_device BEFORE DELETE OR TRUNCATE ON devices FOR EACH STATEMENT EXECUTE FUNCTION forbid_change();
ALTER TABLE releases ADD COLUMN IF NOT EXISTS changed timestamptz DEFAULT now();

-- 补发只继承剩余毫秒数。原订单和原设备的绑定不变。
ALTER TABLE orders ADD COLUMN IF NOT EXISTS replaced uuid UNIQUE REFERENCES licenses;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS remaining_ms bigint CHECK (remaining_ms>0);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS refund_proof text UNIQUE;
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_days_check;
ALTER TABLE orders ADD CONSTRAINT orders_days_check CHECK (
 (replaced IS NULL AND remaining_ms IS NULL AND (days IN (3,7,365) OR days BETWEEN 8 AND 359))
 OR (replaced IS NOT NULL AND remaining_ms IS NOT NULL AND days>0 AND amount=0 AND channel='manual'));
ALTER TABLE orders ADD COLUMN IF NOT EXISTS renewal_hash text;

-- Public site. A trial purchase belongs to exactly one one-time invitation.
create table if not exists sales_config(
 id smallint primary key check(id=1), company text not null default '', contact text not null default '',
 filing text not null default '', smtp text, manual boolean not null default false,
 selling boolean not null default false, modified timestamptz not null default now());
insert into sales_config(id) values(1) on conflict do nothing;
create table if not exists trial_links(
 id uuid primary key, digest text unique, deadline timestamptz not null, session_hash text unique,
 expires timestamptz, disabled boolean not null default false, issued integer not null default 0 check(issued between 0 and 20));
alter table orders add column if not exists trial_id uuid references trial_links;
alter table orders add column if not exists source_hash text;
alter table licenses add column if not exists trial_id uuid references trial_links;
alter table sessions add column if not exists trial_id uuid references trial_links;
create index if not exists pending_source on orders(source_hash,created) where state='pending';
create table if not exists support_inbox(id uuid primary key, received timestamptz default now(), payload text not null);

create table if not exists pay_channels(
 name text primary key check(name in ('alipay','wechat')), merchant_hash text not null,
 sealed text not null, modified timestamptz not null default now()
);
alter table orders add column if not exists pay_qr text;
alter table orders add column if not exists closed_at timestamptz;
