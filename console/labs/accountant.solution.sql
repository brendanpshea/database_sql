-- One way to finish the lab. Used by tests/labs.test.js; not published with the site.
CREATE ROLE reports NOLOGIN;
GRANT SELECT ON sales, sale_items, products TO reports;
GRANT reports TO dana;
