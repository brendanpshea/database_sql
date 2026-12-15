-- The people who work at Half Moon Records, as database roles. The practice console
-- (console/, theme/console/console.js) runs this after records.sql, and again on every
-- reset, so it starts by removing every role that is there.
--
-- Two group roles hold the privileges; people get them by being members. alex, the
-- intern, is the exception and the problem to fix: someone in a hurry granted alex
-- everything, directly.

DO $$
DECLARE r text;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles
           WHERE rolname !~ '^pg_' AND rolname <> current_user LOOP
    EXECUTE format('DROP OWNED BY %I', r);
    EXECUTE format('DROP ROLE %I', r);
  END LOOP;
END $$;

-- A schema made with CREATE SCHEMA (as a reset does) lets nobody in until this.
GRANT USAGE ON SCHEMA public TO PUBLIC;

CREATE ROLE clerks NOLOGIN;      -- sell at the counter
CREATE ROLE managers NOLOGIN;    -- run the shop

GRANT SELECT ON artists, albums, products, customers, sales, sale_items TO clerks;
GRANT INSERT ON sales, sale_items TO clerks;
GRANT UPDATE ON products TO clerks;          -- stock goes down when something sells

GRANT SELECT, INSERT, UPDATE, DELETE
  ON artists, albums, products, customers, sales, sale_items TO managers;

CREATE ROLE maya LOGIN;   GRANT managers TO maya;     -- the owner
CREATE ROLE priya LOGIN;  GRANT clerks TO priya;
CREATE ROLE sam LOGIN;    GRANT clerks TO sam;

CREATE ROLE alex LOGIN;                                -- the intern
GRANT SELECT, INSERT, UPDATE, DELETE
  ON artists, albums, products, customers, sales, sale_items TO alex;
